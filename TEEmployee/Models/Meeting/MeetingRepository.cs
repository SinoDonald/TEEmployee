using Dapper;
using System;
using System.Collections.Generic;
using System.Configuration;
using System.Data;
using System.Data.SQLite;
using System.Linq;

namespace TEEmployee.Models.Meeting
{
    public class MeetingRepository : IMeetingRepository
    {
        private const string DateTimeFormat = "yyyy-MM-dd HH:mm:ss";

        private IDbConnection _conn;

        // 資料表只需在應用程式啟動後建立一次
        private static bool _schemaReady = false;
        private static readonly object _schemaLock = new object();

        public MeetingRepository()
        {
            string meetingConnection = ConfigurationManager.ConnectionStrings["MeetingConnection"].ConnectionString;
            _conn = new SQLiteConnection(meetingConnection);

            // 連線保持開啟到 Dispose，確保 foreign_keys 在整個生命週期都有效
            // (ON DELETE CASCADE / SET NULL 依賴它；連線字串少了 Foreign Keys=True 也不會出錯)
            _conn.Open();
            _conn.Execute("PRAGMA foreign_keys = ON;");

            EnsureSchema();
        }

        private static string Now()
        {
            return DateTime.Now.ToString(DateTimeFormat);
        }

        /// <summary>
        /// 若資料表不存在則自動建立 (Meeting.db 檔案在第一次連線時由 SQLite 自動產生)
        /// </summary>
        private void EnsureSchema()
        {
            if (_schemaReady) return;

            lock (_schemaLock)
            {
                if (_schemaReady) return;

                _conn.Execute(@"
                    CREATE TABLE IF NOT EXISTS Meeting (
                        id          INTEGER PRIMARY KEY AUTOINCREMENT,
                        name        TEXT    NOT NULL,
                        archived    INTEGER NOT NULL DEFAULT 0,
                        created_by  TEXT    NOT NULL,
                        created_at  TEXT    NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS MeetingMember (
                        meeting_id  INTEGER NOT NULL REFERENCES Meeting(id) ON DELETE CASCADE,
                        empno       TEXT    NOT NULL,
                        is_manager  INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (meeting_id, empno)
                    );
                    CREATE INDEX IF NOT EXISTS IX_MeetingMember_empno ON MeetingMember(empno);

                    CREATE TABLE IF NOT EXISTS MeetingCategory (
                        id          INTEGER PRIMARY KEY AUTOINCREMENT,
                        meeting_id  INTEGER NOT NULL REFERENCES Meeting(id) ON DELETE CASCADE,
                        name        TEXT    NOT NULL,
                        UNIQUE (meeting_id, name)
                    );

                    CREATE TABLE IF NOT EXISTS MeetingIssue (
                        id           INTEGER PRIMARY KEY AUTOINCREMENT,
                        meeting_id   INTEGER NOT NULL REFERENCES Meeting(id) ON DELETE CASCADE,
                        category_id  INTEGER NULL REFERENCES MeetingCategory(id) ON DELETE SET NULL,
                        name         TEXT    NOT NULL,
                        content      TEXT    NULL,
                        status       INTEGER NOT NULL DEFAULT 0,
                        due_date     TEXT    NULL,
                        sort_order   INTEGER NOT NULL DEFAULT 0,
                        created_by   TEXT    NOT NULL,
                        created_at   TEXT    NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS IX_MeetingIssue_meeting ON MeetingIssue(meeting_id, sort_order);

                    CREATE TABLE IF NOT EXISTS MeetingIssueAssignee (
                        issue_id  INTEGER NOT NULL REFERENCES MeetingIssue(id) ON DELETE CASCADE,
                        empno     TEXT    NOT NULL,
                        PRIMARY KEY (issue_id, empno)
                    );
                    CREATE INDEX IF NOT EXISTS IX_MeetingIssueAssignee_empno ON MeetingIssueAssignee(empno);

                    CREATE TABLE IF NOT EXISTS IssueProgress (
                        id          INTEGER PRIMARY KEY AUTOINCREMENT,
                        issue_id    INTEGER NOT NULL REFERENCES MeetingIssue(id) ON DELETE CASCADE,
                        content     TEXT    NOT NULL,
                        empno       TEXT    NOT NULL,
                        created_at  TEXT    NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS IX_IssueProgress_issue ON IssueProgress(issue_id, created_at);");

                _schemaReady = true;
            }
        }

        // ───────────────────────── 會議 ─────────────────────────

        /// <summary>
        /// 取得某員工參與的會議 (含成員清單，不含事項)
        /// </summary>
        public List<Meeting> GetMeetingsByEmpno(string empno, bool includeArchived)
        {
            string sql = @"
                SELECT m.*
                FROM Meeting AS m
                JOIN MeetingMember AS mm ON mm.meeting_id = m.id
                WHERE mm.empno = @empno AND (@includeArchived = 1 OR m.archived = 0)
                ORDER BY m.archived, m.id DESC;";

            var meetings = _conn.Query<Meeting>(sql, new { empno, includeArchived = includeArchived ? 1 : 0 }).ToList();
            if (meetings.Count == 0) return meetings;

            var ids = meetings.Select(x => x.id).ToList();
            var members = _conn.Query<MeetingMember>(
                "SELECT * FROM MeetingMember WHERE meeting_id IN @ids ORDER BY is_manager DESC, empno;",
                new { ids }).ToList();

            var lookup = members.ToLookup(x => x.meeting_id);
            meetings.ForEach(m => m.members = lookup[m.id].ToList());

            return meetings;
        }

        /// <summary>
        /// 取得完整會議 (成員、分類、事項、負責人、進度)。
        /// allProgresses = false 時每個事項只載入最新一筆進度 (列表頁用)；true 時載入全部 (新到舊)。
        /// 兩種情況 latestProgress 都會填入。
        /// </summary>
        public Meeting GetMeeting(int id, bool allProgresses)
        {
            string progressSql = allProgresses
                ? @"SELECT p.*
                    FROM IssueProgress AS p
                    JOIN MeetingIssue AS i ON i.id = p.issue_id
                    WHERE i.meeting_id = @id
                    ORDER BY p.created_at DESC, p.id DESC;"
                : @"SELECT id, issue_id, content, empno, created_at FROM (
                        SELECT p.*,
                               ROW_NUMBER() OVER (PARTITION BY p.issue_id
                                                  ORDER BY p.created_at DESC, p.id DESC) AS rn
                        FROM IssueProgress AS p
                        JOIN MeetingIssue AS i ON i.id = p.issue_id
                        WHERE i.meeting_id = @id
                    ) WHERE rn = 1;";

            string sql = @"
                SELECT * FROM Meeting WHERE id = @id;
                SELECT * FROM MeetingMember WHERE meeting_id = @id ORDER BY is_manager DESC, empno;
                SELECT * FROM MeetingCategory WHERE meeting_id = @id ORDER BY id;
                SELECT * FROM MeetingIssue WHERE meeting_id = @id ORDER BY sort_order, id;
                SELECT a.*
                FROM MeetingIssueAssignee AS a
                JOIN MeetingIssue AS i ON i.id = a.issue_id
                WHERE i.meeting_id = @id
                ORDER BY a.empno;
            " + progressSql;

            using (var multi = _conn.QueryMultiple(sql, new { id }))
            {
                var meeting = multi.Read<Meeting>().FirstOrDefault();
                if (meeting == null) return null;

                meeting.members = multi.Read<MeetingMember>().ToList();
                meeting.categories = multi.Read<MeetingCategory>().ToList();
                meeting.issues = multi.Read<MeetingIssue>().ToList();

                var assignees = multi.Read<MeetingIssueAssignee>().ToLookup(x => x.issue_id);
                var progresses = multi.Read<IssueProgress>().ToLookup(x => x.issue_id);

                foreach (var issue in meeting.issues)
                {
                    issue.assignees = assignees[issue.id].ToList();
                    issue.progresses = progresses[issue.id].ToList();
                    issue.latestProgress = issue.progresses.FirstOrDefault();
                }

                return meeting;
            }
        }

        /// <summary>
        /// 新增會議，並在同一交易內寫入 meeting.members (Service 負責把建立者放進去當管理者)。
        /// 回傳新會議 id；失敗回傳 0。
        /// </summary>
        public int InsertMeeting(Meeting meeting)
        {
            using (var tran = _conn.BeginTransaction())
            {
                try
                {
                    meeting.created_at = Now();

                    int id = _conn.ExecuteScalar<int>(@"
                        INSERT INTO Meeting (name, archived, created_by, created_at)
                        VALUES (@name, @archived, @created_by, @created_at);
                        SELECT last_insert_rowid();", meeting, tran);

                    foreach (var member in meeting.members)
                    {
                        member.meeting_id = id;
                        _conn.Execute(@"
                            INSERT INTO MeetingMember (meeting_id, empno, is_manager)
                            VALUES (@meeting_id, @empno, @is_manager);", member, tran);
                    }

                    tran.Commit();
                    meeting.id = id;
                    return id;
                }
                catch (Exception)
                {
                    tran.Rollback();
                    return 0;
                }
            }
        }

        public bool UpdateMeeting(Meeting meeting)
        {
            int ret = _conn.Execute("UPDATE Meeting SET name = @name WHERE id = @id;", meeting);
            return ret > 0;
        }

        public bool SetArchived(int id, bool archived)
        {
            int ret = _conn.Execute("UPDATE Meeting SET archived = @archived WHERE id = @id;", new { id, archived });
            return ret > 0;
        }

        /// <summary>
        /// 刪除會議；成員、分類、事項、負責人、進度由 ON DELETE CASCADE 一併刪除
        /// </summary>
        public bool DeleteMeeting(int id)
        {
            int ret = _conn.Execute("DELETE FROM Meeting WHERE id = @id;", new { id });
            return ret > 0;
        }

        /// <summary>
        /// 各會議的事項統計 (列表卡片用)。today 格式 yyyy-MM-dd，用來判斷逾期。
        /// 沒有任何事項的會議不會出現在結果中。
        /// </summary>
        public List<MeetingStats> GetMeetingStats(List<int> meetingIds, string today)
        {
            if (meetingIds == null || meetingIds.Count == 0) return new List<MeetingStats>();

            string sql = @"
                SELECT i.meeting_id,
                       SUM(CASE WHEN i.status = 0 THEN 1 ELSE 0 END) AS tracking,
                       SUM(CASE WHEN i.status = 1 THEN 1 ELSE 0 END) AS suggest_close,
                       SUM(CASE WHEN i.status = 2 THEN 1 ELSE 0 END) AS closed,
                       SUM(CASE WHEN i.status <> 2 AND IFNULL(i.due_date, '') <> '' AND i.due_date < @today
                                THEN 1 ELSE 0 END) AS overdue,
                       MAX(p.last_at) AS last_progress_at
                FROM MeetingIssue AS i
                LEFT JOIN (SELECT issue_id, MAX(created_at) AS last_at FROM IssueProgress GROUP BY issue_id) AS p
                       ON p.issue_id = i.id
                WHERE i.meeting_id IN @meetingIds
                GROUP BY i.meeting_id;";

            return _conn.Query<MeetingStats>(sql, new { meetingIds, today }).ToList();
        }

        // ───────────────────────── 成員 ─────────────────────────

        public List<MeetingMember> GetMembers(int meetingId)
        {
            return _conn.Query<MeetingMember>(
                "SELECT * FROM MeetingMember WHERE meeting_id = @meetingId ORDER BY is_manager DESC, empno;",
                new { meetingId }).ToList();
        }

        public MeetingMember GetMember(int meetingId, string empno)
        {
            return _conn.QueryFirstOrDefault<MeetingMember>(
                "SELECT * FROM MeetingMember WHERE meeting_id = @meetingId AND empno = @empno;",
                new { meetingId, empno });
        }

        /// <summary>
        /// 新增成員；已存在 (PK 重複) 時回傳 false
        /// </summary>
        public bool InsertMember(MeetingMember member)
        {
            int ret = _conn.Execute(@"
                INSERT OR IGNORE INTO MeetingMember (meeting_id, empno, is_manager)
                VALUES (@meeting_id, @empno, @is_manager);", member);
            return ret > 0;
        }

        public bool SetManager(int meetingId, string empno, bool isManager)
        {
            int ret = _conn.Execute(@"
                UPDATE MeetingMember SET is_manager = @isManager
                WHERE meeting_id = @meetingId AND empno = @empno;", new { meetingId, empno, isManager });
            return ret > 0;
        }

        /// <summary>
        /// 移除成員，並在同一交易內清除他在此會議所有事項的負責人紀錄
        /// </summary>
        public bool DeleteMember(int meetingId, string empno)
        {
            using (var tran = _conn.BeginTransaction())
            {
                try
                {
                    _conn.Execute(@"
                        DELETE FROM MeetingIssueAssignee
                        WHERE empno = @empno
                          AND issue_id IN (SELECT id FROM MeetingIssue WHERE meeting_id = @meetingId);",
                        new { meetingId, empno }, tran);

                    int ret = _conn.Execute(
                        "DELETE FROM MeetingMember WHERE meeting_id = @meetingId AND empno = @empno;",
                        new { meetingId, empno }, tran);

                    tran.Commit();
                    return ret > 0;
                }
                catch (Exception)
                {
                    tran.Rollback();
                    return false;
                }
            }
        }

        // ───────────────────────── 分類 ─────────────────────────

        public List<MeetingCategory> GetCategories(int meetingId)
        {
            return _conn.Query<MeetingCategory>(
                "SELECT * FROM MeetingCategory WHERE meeting_id = @meetingId ORDER BY id;",
                new { meetingId }).ToList();
        }

        public MeetingCategory GetCategory(int id)
        {
            return _conn.QueryFirstOrDefault<MeetingCategory>(
                "SELECT * FROM MeetingCategory WHERE id = @id;", new { id });
        }

        /// <summary>
        /// 新增分類；同會議已有同名分類時回傳 0
        /// </summary>
        public int InsertCategory(MeetingCategory category)
        {
            int id = _conn.ExecuteScalar<int>(@"
                INSERT OR IGNORE INTO MeetingCategory (meeting_id, name)
                VALUES (@meeting_id, @name);
                SELECT CASE WHEN changes() > 0 THEN last_insert_rowid() ELSE 0 END;", category);

            category.id = id;
            return id;
        }

        /// <summary>
        /// 重新命名分類；與同會議其他分類同名時回傳 false
        /// </summary>
        public bool UpdateCategory(MeetingCategory category)
        {
            try
            {
                int ret = _conn.Execute("UPDATE MeetingCategory SET name = @name WHERE id = @id;", category);
                return ret > 0;
            }
            catch (SQLiteException)
            {
                return false;
            }
        }

        /// <summary>
        /// 刪除分類；使用此分類的事項變為未分類 (ON DELETE SET NULL)
        /// </summary>
        public bool DeleteCategory(int id)
        {
            int ret = _conn.Execute("DELETE FROM MeetingCategory WHERE id = @id;", new { id });
            return ret > 0;
        }

        // ───────────────────────── 事項 ─────────────────────────

        /// <summary>
        /// 取得單一事項 (含負責人與全部進度，新到舊)
        /// </summary>
        public MeetingIssue GetIssue(int id)
        {
            string sql = @"
                SELECT * FROM MeetingIssue WHERE id = @id;
                SELECT * FROM MeetingIssueAssignee WHERE issue_id = @id ORDER BY empno;
                SELECT * FROM IssueProgress WHERE issue_id = @id ORDER BY created_at DESC, id DESC;";

            using (var multi = _conn.QueryMultiple(sql, new { id }))
            {
                var issue = multi.Read<MeetingIssue>().FirstOrDefault();
                if (issue == null) return null;

                issue.assignees = multi.Read<MeetingIssueAssignee>().ToList();
                issue.progresses = multi.Read<IssueProgress>().ToList();
                issue.latestProgress = issue.progresses.FirstOrDefault();

                return issue;
            }
        }

        /// <summary>
        /// 某員工負責、尚未結案的議題 (只含進行中的會議)，附會議名稱、分類名稱、負責人與最新一筆進度
        /// </summary>
        public List<MyIssue> GetOpenIssuesByAssignee(string empno)
        {
            string sql = @"
                SELECT i.*, m.name AS meeting_name, c.name AS category_name
                FROM MeetingIssue AS i
                JOIN MeetingIssueAssignee AS me ON me.issue_id = i.id AND me.empno = @empno
                JOIN Meeting AS m ON m.id = i.meeting_id AND m.archived = 0
                LEFT JOIN MeetingCategory AS c ON c.id = i.category_id
                WHERE i.status <> 2
                ORDER BY IFNULL(i.due_date, '9999-99-99'), i.meeting_id, i.sort_order;";

            var issues = _conn.Query<MyIssue>(sql, new { empno }).ToList();
            if (issues.Count == 0) return issues;

            var ids = issues.Select(x => x.id).ToList();

            var assignees = _conn.Query<MeetingIssueAssignee>(
                "SELECT * FROM MeetingIssueAssignee WHERE issue_id IN @ids ORDER BY empno;", new { ids })
                .ToLookup(x => x.issue_id);

            var latest = _conn.Query<IssueProgress>(@"
                SELECT id, issue_id, content, empno, created_at FROM (
                    SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.issue_id ORDER BY p.created_at DESC, p.id DESC) AS rn
                    FROM IssueProgress AS p
                    WHERE p.issue_id IN @ids
                ) WHERE rn = 1;", new { ids })
                .ToDictionary(x => x.issue_id);

            foreach (var issue in issues)
            {
                issue.assignees = assignees[issue.id].ToList();
                IssueProgress p;
                if (latest.TryGetValue(issue.id, out p))
                {
                    issue.latestProgress = p;
                    issue.progresses = new List<IssueProgress> { p };
                }
            }

            return issues;
        }

        /// <summary>
        /// 新增事項 (排在會議最後)，並在同一交易內寫入 issue.assignees。
        /// 回傳新事項 id；失敗回傳 0。
        /// </summary>
        public int InsertIssue(MeetingIssue issue)
        {
            using (var tran = _conn.BeginTransaction())
            {
                try
                {
                    issue.created_at = Now();
                    issue.sort_order = _conn.ExecuteScalar<int>(
                        "SELECT IFNULL(MAX(sort_order), 0) + 1 FROM MeetingIssue WHERE meeting_id = @meeting_id;",
                        issue, tran);

                    int id = _conn.ExecuteScalar<int>(@"
                        INSERT INTO MeetingIssue (meeting_id, category_id, name, content, status, due_date, sort_order, created_by, created_at)
                        VALUES (@meeting_id, @category_id, @name, @content, @status, @due_date, @sort_order, @created_by, @created_at);
                        SELECT last_insert_rowid();", issue, tran);

                    InsertAssignees(id, issue.assignees, tran);

                    tran.Commit();
                    issue.id = id;
                    return id;
                }
                catch (Exception)
                {
                    tran.Rollback();
                    return 0;
                }
            }
        }

        /// <summary>
        /// 更新事項內容 (不含 sort_order，排序用 ReorderIssues)，並以 issue.assignees 取代原本的負責人
        /// </summary>
        public bool UpdateIssue(MeetingIssue issue)
        {
            using (var tran = _conn.BeginTransaction())
            {
                try
                {
                    int ret = _conn.Execute(@"
                        UPDATE MeetingIssue
                        SET category_id = @category_id, name = @name, content = @content,
                            status = @status, due_date = @due_date
                        WHERE id = @id;", issue, tran);

                    if (ret == 0)
                    {
                        tran.Rollback();
                        return false;
                    }

                    _conn.Execute("DELETE FROM MeetingIssueAssignee WHERE issue_id = @id;", new { issue.id }, tran);
                    InsertAssignees(issue.id, issue.assignees, tran);

                    tran.Commit();
                    return true;
                }
                catch (Exception)
                {
                    tran.Rollback();
                    return false;
                }
            }
        }

        private void InsertAssignees(int issueId, List<MeetingIssueAssignee> assignees, IDbTransaction tran)
        {
            if (assignees == null) return;

            foreach (var empno in assignees.Select(x => x.empno).Where(x => !string.IsNullOrEmpty(x)).Distinct())
            {
                _conn.Execute(
                    "INSERT INTO MeetingIssueAssignee (issue_id, empno) VALUES (@issueId, @empno);",
                    new { issueId, empno }, tran);
            }
        }

        /// <summary>
        /// 刪除事項；負責人與進度由 ON DELETE CASCADE 一併刪除
        /// </summary>
        public bool DeleteIssue(int id)
        {
            int ret = _conn.Execute("DELETE FROM MeetingIssue WHERE id = @id;", new { id });
            return ret > 0;
        }

        /// <summary>
        /// 依前端傳來的完整順序重編 sort_order 為 1..n。
        /// 只更新屬於該會議的事項 (其他會議的 id 會被忽略)。
        /// </summary>
        public bool ReorderIssues(int meetingId, List<int> orderedIssueIds)
        {
            if (orderedIssueIds == null) return false;

            using (var tran = _conn.BeginTransaction())
            {
                try
                {
                    var rows = orderedIssueIds.Distinct()
                        .Select((issueId, index) => new { meetingId, issueId, sort_order = index + 1 });

                    _conn.Execute(@"
                        UPDATE MeetingIssue SET sort_order = @sort_order
                        WHERE id = @issueId AND meeting_id = @meetingId;", rows, tran);

                    tran.Commit();
                    return true;
                }
                catch (Exception)
                {
                    tran.Rollback();
                    return false;
                }
            }
        }

        // ───────────────────────── 進度 ─────────────────────────

        public IssueProgress GetProgress(int id)
        {
            return _conn.QueryFirstOrDefault<IssueProgress>(
                "SELECT * FROM IssueProgress WHERE id = @id;", new { id });
        }

        /// <summary>
        /// 新增進度；回傳新進度 id，失敗回傳 0
        /// </summary>
        public int InsertProgress(IssueProgress progress)
        {
            progress.created_at = Now();

            int id = _conn.ExecuteScalar<int>(@"
                INSERT INTO IssueProgress (issue_id, content, empno, created_at)
                VALUES (@issue_id, @content, @empno, @created_at);
                SELECT last_insert_rowid();", progress);

            progress.id = id;
            return id;
        }

        /// <summary>
        /// 只更新內容；填寫人與時間不變
        /// </summary>
        public bool UpdateProgress(IssueProgress progress)
        {
            int ret = _conn.Execute("UPDATE IssueProgress SET content = @content WHERE id = @id;", progress);
            return ret > 0;
        }

        public bool DeleteProgress(int id)
        {
            int ret = _conn.Execute("DELETE FROM IssueProgress WHERE id = @id;", new { id });
            return ret > 0;
        }

        public void Dispose()
        {
            _conn.Close();
            _conn.Dispose();
        }
    }
}
