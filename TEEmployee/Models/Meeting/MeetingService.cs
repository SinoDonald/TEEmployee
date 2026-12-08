using System;
using System.Collections.Generic;
using System.Linq;

namespace TEEmployee.Models.Meeting
{
    /// <summary>
    /// 會議追蹤議題 Service：帶入登入者、填入姓名，並檢查所有權限規則。
    ///
    /// 權限規則
    ///   會議：任何人都可以建立；建立者自動成為管理者。
    ///         只有成員可以查看；改名／封存／刪除限管理者。
    ///   成員：加入／移除成員、設定／取消管理者，限管理者。
    ///         會議至少要有一位管理者 (唯一的管理者不能取消自己的管理者身分，也不能被移除)。
    ///   分類：新增／改名／刪除，限管理者。
    ///   議題：新增／修改／刪除／排序，限管理者；負責人由管理者指派，且必須是會議成員。
    ///   進度：只有議題負責人可以新增；負責人只能修改／刪除自己填寫的進度。
    ///
    /// 權限不足或資料不正確時回傳 false / 0 / null。
    /// </summary>
    public class MeetingService : IDisposable
    {
        private IMeetingRepository _meetingRepository;
        private IUserRepository _userRepository;

        // 每個 request 只查一次 User.db
        private Dictionary<string, string> _names;

        public MeetingService()
        {
            _meetingRepository = new MeetingRepository();
            _userRepository = new UserRepository();
        }

        // ───────────────────────── 姓名 ─────────────────────────

        private Dictionary<string, string> Names
        {
            get
            {
                if (_names == null)
                {
                    // user 與 customUser 可能有相同員編，取第一筆避免 ToDictionary 重複鍵錯誤
                    _names = _userRepository.GetAll()
                        .Where(x => !string.IsNullOrEmpty(x.empno))
                        .GroupBy(x => x.empno)
                        .ToDictionary(g => g.Key, g => g.First().name);
                }
                return _names;
            }
        }

        /// <summary>查無此人時回傳員編</summary>
        private string NameOf(string empno)
        {
            if (string.IsNullOrEmpty(empno)) return empno;
            string name;
            return Names.TryGetValue(empno, out name) && !string.IsNullOrEmpty(name) ? name : empno;
        }

        private void FillNames(Meeting meeting)
        {
            if (meeting == null) return;
            meeting.members.ForEach(x => x.name = NameOf(x.empno));
            meeting.issues.ForEach(FillNames);
        }

        private void FillNames(MeetingIssue issue)
        {
            if (issue == null) return;
            issue.assignees.ForEach(x => x.name = NameOf(x.empno));
            issue.progresses.ForEach(x => x.name = NameOf(x.empno));
            if (issue.latestProgress != null) issue.latestProgress.name = NameOf(issue.latestProgress.empno);
        }

        /// <summary>選擇成員用的員工清單 (員編、姓名)</summary>
        public List<MeetingMember> GetUsers()
        {
            return Names
                .Select(x => new MeetingMember { empno = x.Key, name = x.Value })
                .OrderBy(x => x.empno)
                .ToList();
        }

        /// <summary>目前登入者 (員編、姓名)，前端用來判斷管理者／負責人與顯示自己的進度</summary>
        public MeetingMember GetMe(string empno)
        {
            return new MeetingMember { empno = empno, name = NameOf(empno) };
        }

        // ───────────────────────── 權限判斷 ─────────────────────────

        private bool IsMember(int meetingId, string empno)
        {
            return _meetingRepository.GetMember(meetingId, empno) != null;
        }

        private bool IsManager(int meetingId, string empno)
        {
            var member = _meetingRepository.GetMember(meetingId, empno);
            return member != null && member.is_manager;
        }

        private static bool IsAssignee(MeetingIssue issue, string empno)
        {
            return issue != null && issue.assignees.Any(x => x.empno == empno);
        }

        /// <summary>此成員是否為會議中唯一的管理者</summary>
        private bool IsOnlyManager(int meetingId, string empno)
        {
            var managers = _meetingRepository.GetMembers(meetingId).Where(x => x.is_manager).ToList();
            return managers.Count == 1 && managers[0].empno == empno;
        }

        /// <summary>
        /// 議題資料檢查：負責人必須是會議成員、分類必須屬於同一個會議。
        /// </summary>
        private bool IsValidIssue(MeetingIssue issue)
        {
            if (issue.category_id != null)
            {
                var category = _meetingRepository.GetCategory(issue.category_id.Value);
                if (category == null || category.meeting_id != issue.meeting_id) return false;
            }

            var members = new HashSet<string>(_meetingRepository.GetMembers(issue.meeting_id).Select(x => x.empno));
            return issue.assignees.All(x => members.Contains(x.empno));
        }

        // ───────────────────────── 會議 ─────────────────────────

        /// <summary>
        /// 會議列表卡片用：我參與的會議 (含已封存) ＋成員姓名＋議題統計
        /// </summary>
        public List<MeetingSummary> GetMeetingSummaries(string empno)
        {
            var meetings = _meetingRepository.GetMeetingsByEmpno(empno, true);
            var stats = _meetingRepository
                .GetMeetingStats(meetings.Select(x => x.id).ToList(), DateTime.Today.ToString("yyyy-MM-dd"))
                .ToDictionary(x => x.meeting_id);

            return meetings.Select(m =>
            {
                FillNames(m);
                MeetingStats s;
                if (!stats.TryGetValue(m.id, out s)) s = new MeetingStats { meeting_id = m.id };

                return new MeetingSummary
                {
                    id = m.id,
                    name = m.name,
                    archived = m.archived,
                    created_by = m.created_by,
                    created_by_name = NameOf(m.created_by),
                    created_at = m.created_at,
                    members = m.members,
                    is_manager = m.members.Any(x => x.empno == empno && x.is_manager),
                    stats = s,
                };
            }).ToList();
        }

        /// <summary>
        /// 我負責、尚未結案的議題 (跨所有進行中的會議)，首頁「我負責的議題」用
        /// </summary>
        public List<MyIssue> GetMyOpenIssues(string empno)
        {
            var ret = _meetingRepository.GetOpenIssuesByAssignee(empno);
            ret.ForEach(FillNames);
            return ret;
        }

        public List<Meeting> GetMyMeetings(string empno, bool includeArchived)
        {
            var ret = _meetingRepository.GetMeetingsByEmpno(empno, includeArchived);
            ret.ForEach(FillNames);
            return ret;
        }

        /// <summary>取得完整會議；不是成員時回傳 null</summary>
        public Meeting GetMeeting(int id, string empno)
        {
            if (!IsMember(id, empno)) return null;

            var ret = _meetingRepository.GetMeeting(id, true);
            FillNames(ret);
            return ret;
        }

        /// <summary>任何人都可以建立會議，建立者自動成為管理者。回傳新會議 id，失敗回傳 0</summary>
        public int CreateMeeting(string name, string empno)
        {
            if (string.IsNullOrWhiteSpace(name)) return 0;

            var meeting = new Meeting { name = name.Trim(), created_by = empno };
            meeting.members.Add(new MeetingMember { empno = empno, is_manager = true });

            return _meetingRepository.InsertMeeting(meeting);
        }

        public bool UpdateMeeting(int id, string name, string empno)
        {
            if (string.IsNullOrWhiteSpace(name)) return false;
            if (!IsManager(id, empno)) return false;

            return _meetingRepository.UpdateMeeting(new Meeting { id = id, name = name.Trim() });
        }

        public bool SetArchived(int id, bool archived, string empno)
        {
            if (!IsManager(id, empno)) return false;
            return _meetingRepository.SetArchived(id, archived);
        }

        public bool DeleteMeeting(int id, string empno)
        {
            if (!IsManager(id, empno)) return false;
            return _meetingRepository.DeleteMeeting(id);
        }

        // ───────────────────────── 成員 ─────────────────────────

        public bool AddMember(int meetingId, string memberEmpno, bool isManager, string empno)
        {
            if (string.IsNullOrWhiteSpace(memberEmpno)) return false;
            if (!IsManager(meetingId, empno)) return false;

            memberEmpno = memberEmpno.Trim();
            if (!Names.ContainsKey(memberEmpno)) return false;      // 必須是 User.db 中的員工

            return _meetingRepository.InsertMember(new MeetingMember { meeting_id = meetingId, empno = memberEmpno, is_manager = isManager });
        }

        public bool SetManager(int meetingId, string memberEmpno, bool isManager, string empno)
        {
            if (!IsManager(meetingId, empno)) return false;
            if (!isManager && IsOnlyManager(meetingId, memberEmpno)) return false;   // 至少保留一位管理者

            return _meetingRepository.SetManager(meetingId, memberEmpno, isManager);
        }

        public bool RemoveMember(int meetingId, string memberEmpno, string empno)
        {
            if (!IsManager(meetingId, empno)) return false;
            if (IsOnlyManager(meetingId, memberEmpno)) return false;                 // 至少保留一位管理者

            return _meetingRepository.DeleteMember(meetingId, memberEmpno);
        }

        // ───────────────────────── 分類 ─────────────────────────

        public int AddCategory(int meetingId, string name, string empno)
        {
            if (string.IsNullOrWhiteSpace(name)) return 0;
            if (!IsManager(meetingId, empno)) return 0;

            return _meetingRepository.InsertCategory(new MeetingCategory { meeting_id = meetingId, name = name.Trim() });
        }

        public bool RenameCategory(int id, string name, string empno)
        {
            if (string.IsNullOrWhiteSpace(name)) return false;
            var category = _meetingRepository.GetCategory(id);
            if (category == null || !IsManager(category.meeting_id, empno)) return false;

            return _meetingRepository.UpdateCategory(new MeetingCategory { id = id, name = name.Trim() });
        }

        public bool DeleteCategory(int id, string empno)
        {
            var category = _meetingRepository.GetCategory(id);
            if (category == null || !IsManager(category.meeting_id, empno)) return false;

            return _meetingRepository.DeleteCategory(id);
        }

        // ───────────────────────── 議題 ─────────────────────────

        public int AddIssue(MeetingIssue issue, string empno)
        {
            if (issue == null || string.IsNullOrWhiteSpace(issue.name)) return 0;
            if (!IsManager(issue.meeting_id, empno)) return 0;
            if (issue.assignees == null) issue.assignees = new List<MeetingIssueAssignee>();
            if (!IsValidIssue(issue)) return 0;

            issue.created_by = empno;
            return _meetingRepository.InsertIssue(issue);
        }

        public bool UpdateIssue(MeetingIssue issue, string empno)
        {
            if (issue == null || string.IsNullOrWhiteSpace(issue.name)) return false;

            // 以資料庫中的議題判斷所屬會議，避免前端竄改 meeting_id
            var existing = _meetingRepository.GetIssue(issue.id);
            if (existing == null || !IsManager(existing.meeting_id, empno)) return false;

            issue.meeting_id = existing.meeting_id;
            if (issue.assignees == null) issue.assignees = new List<MeetingIssueAssignee>();
            if (!IsValidIssue(issue)) return false;

            return _meetingRepository.UpdateIssue(issue);
        }

        public bool DeleteIssue(int id, string empno)
        {
            var existing = _meetingRepository.GetIssue(id);
            if (existing == null || !IsManager(existing.meeting_id, empno)) return false;

            return _meetingRepository.DeleteIssue(id);
        }

        public bool ReorderIssues(int meetingId, List<int> orderedIssueIds, string empno)
        {
            if (!IsManager(meetingId, empno)) return false;
            return _meetingRepository.ReorderIssues(meetingId, orderedIssueIds);
        }

        // ───────────────────────── 進度 ─────────────────────────

        /// <summary>只有議題負責人可以新增進度</summary>
        public int AddProgress(int issueId, string content, string empno)
        {
            if (string.IsNullOrWhiteSpace(content)) return 0;
            if (!IsAssignee(_meetingRepository.GetIssue(issueId), empno)) return 0;

            return _meetingRepository.InsertProgress(new IssueProgress { issue_id = issueId, content = content, empno = empno });
        }

        /// <summary>負責人只能修改自己填寫的進度</summary>
        public bool UpdateProgress(int id, string content, string empno)
        {
            if (string.IsNullOrWhiteSpace(content)) return false;
            if (!CanChangeProgress(id, empno)) return false;

            return _meetingRepository.UpdateProgress(new IssueProgress { id = id, content = content });
        }

        /// <summary>負責人只能刪除自己填寫的進度</summary>
        public bool DeleteProgress(int id, string empno)
        {
            if (!CanChangeProgress(id, empno)) return false;
            return _meetingRepository.DeleteProgress(id);
        }

        private bool CanChangeProgress(int progressId, string empno)
        {
            var progress = _meetingRepository.GetProgress(progressId);
            if (progress == null || progress.empno != empno) return false;

            return IsAssignee(_meetingRepository.GetIssue(progress.issue_id), empno);
        }

        public class MeetingSummary
        {
            public int id { get; set; }
            public string name { get; set; }
            public bool archived { get; set; }
            public string created_by { get; set; }
            public string created_by_name { get; set; }
            public string created_at { get; set; }
            public List<MeetingMember> members { get; set; }
            /// <summary>目前登入者是否為此會議管理者</summary>
            public bool is_manager { get; set; }
            public MeetingStats stats { get; set; }
        }

        public void Dispose()
        {
            _meetingRepository.Dispose();
            _userRepository.Dispose();
        }
    }
}
