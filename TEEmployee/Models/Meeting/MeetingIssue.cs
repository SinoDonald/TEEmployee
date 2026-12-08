using System;
using System.Collections.Generic;
using System.Web.Mvc;

namespace TEEmployee.Models.Meeting
{
    /// <summary>
    /// 會議追蹤事項
    /// </summary>
    public class MeetingIssue
    {
        public int id { get; set; }
        public int meeting_id { get; set; }
        /// <summary>null = 未分類</summary>
        public int? category_id { get; set; }
        [AllowHtml]   // 允許輸入 < > 等字元 (前端以 ng-bind 顯示，不會執行)
        public string name { get; set; }
        [AllowHtml]
        public string content { get; set; }
        public IssueStatus status { get; set; }
        /// <summary>yyyy-MM-dd</summary>
        public string due_date { get; set; }
        /// <summary>會議內的手動排序 (1..n)</summary>
        public int sort_order { get; set; }
        public string created_by { get; set; }
        public string created_at { get; set; }

        /// <summary>負責人</summary>
        public List<MeetingIssueAssignee> assignees { get; set; }
        /// <summary>進度 (新到舊)</summary>
        public List<IssueProgress> progresses { get; set; }
        /// <summary>最新一筆進度；不存，查詢時填入</summary>
        public IssueProgress latestProgress { get; set; }

        public MeetingIssue()
        {
            status = IssueStatus.Tracking;
            assignees = new List<MeetingIssueAssignee>();
            progresses = new List<IssueProgress>();
        }
    }

    /// <summary>
    /// 「我負責的議題」清單用：議題＋所屬會議名稱＋分類名稱 (查詢結果，不存)
    /// </summary>
    public class MyIssue : MeetingIssue
    {
        public string meeting_name { get; set; }
        public string category_name { get; set; }
    }

    /// <summary>
    /// 事項負責人 (必須是該會議成員)
    /// </summary>
    public class MeetingIssueAssignee
    {
        public int issue_id { get; set; }
        public string empno { get; set; }
        /// <summary>讀取時由 User.db 填入，不存</summary>
        public string name { get; set; }
    }

    /// <summary>
    /// 事項進度
    /// </summary>
    public class IssueProgress
    {
        public int id { get; set; }
        public int issue_id { get; set; }
        [AllowHtml]
        public string content { get; set; }
        /// <summary>填寫人員編</summary>
        public string empno { get; set; }
        /// <summary>讀取時由 User.db 填入，不存</summary>
        public string name { get; set; }
        /// <summary>yyyy-MM-dd HH:mm:ss</summary>
        public string created_at { get; set; }
    }

    /// <summary>
    /// 事項狀態；數值會存進資料庫，請勿更改既有數值
    /// </summary>
    public enum IssueStatus
    {
        Tracking = 0,       // 持續追蹤
        SuggestClose = 1,   // 建議結案
        Closed = 2          // 結案
    }
}
