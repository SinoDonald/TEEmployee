using System;
using System.Collections.Generic;

namespace TEEmployee.Models.Meeting
{
    /// <summary>
    /// 會議 (追蹤事項的容器)
    /// </summary>
    public class Meeting
    {
        public int id { get; set; }
        public string name { get; set; }
        /// <summary>已封存 (唯讀)</summary>
        public bool archived { get; set; }
        /// <summary>建立者員編</summary>
        public string created_by { get; set; }
        /// <summary>yyyy-MM-dd HH:mm:ss</summary>
        public string created_at { get; set; }

        public List<MeetingMember> members { get; set; }
        public List<MeetingCategory> categories { get; set; }
        public List<MeetingIssue> issues { get; set; }

        public Meeting()
        {
            members = new List<MeetingMember>();
            categories = new List<MeetingCategory>();
            issues = new List<MeetingIssue>();
        }
    }

    /// <summary>
    /// 會議成員；is_manager = true 為管理者 (管理者必為成員，可多位)
    /// </summary>
    public class MeetingMember
    {
        public int meeting_id { get; set; }
        public string empno { get; set; }
        public bool is_manager { get; set; }
        /// <summary>讀取時由 User.db 填入，不存</summary>
        public string name { get; set; }
    }

    /// <summary>
    /// 會議的事項統計 (查詢結果，不存)
    /// </summary>
    public class MeetingStats
    {
        public int meeting_id { get; set; }
        /// <summary>持續追蹤</summary>
        public int tracking { get; set; }
        /// <summary>建議結案</summary>
        public int suggest_close { get; set; }
        /// <summary>結案</summary>
        public int closed { get; set; }
        /// <summary>未結案且已過期限</summary>
        public int overdue { get; set; }
        /// <summary>最新一筆進度時間</summary>
        public string last_progress_at { get; set; }
    }

    /// <summary>
    /// 會議自訂的事項分類
    /// </summary>
    public class MeetingCategory
    {
        public int id { get; set; }
        public int meeting_id { get; set; }
        public string name { get; set; }
    }
}
