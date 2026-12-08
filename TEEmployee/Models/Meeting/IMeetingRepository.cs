using System;
using System.Collections.Generic;

namespace TEEmployee.Models.Meeting
{
    /// <summary>
    /// Meeting.db 的資料存取。只負責讀寫，商業規則 (權限、最後一位管理者、封存唯讀...) 在 Service 檢查。
    /// 回傳物件的 name 欄位 (成員、負責人、進度填寫人) 不在這裡填，由 Service 從 User.db 對應。
    /// </summary>
    interface IMeetingRepository : IDisposable
    {
        // 會議
        List<Meeting> GetMeetingsByEmpno(string empno, bool includeArchived);
        Meeting GetMeeting(int id, bool allProgresses);
        int InsertMeeting(Meeting meeting);
        bool UpdateMeeting(Meeting meeting);
        bool SetArchived(int id, bool archived);
        bool DeleteMeeting(int id);
        List<MeetingStats> GetMeetingStats(List<int> meetingIds, string today);

        // 成員
        List<MeetingMember> GetMembers(int meetingId);
        MeetingMember GetMember(int meetingId, string empno);
        bool InsertMember(MeetingMember member);
        bool SetManager(int meetingId, string empno, bool isManager);
        bool DeleteMember(int meetingId, string empno);

        // 分類
        List<MeetingCategory> GetCategories(int meetingId);
        MeetingCategory GetCategory(int id);
        int InsertCategory(MeetingCategory category);
        bool UpdateCategory(MeetingCategory category);
        bool DeleteCategory(int id);

        // 事項
        MeetingIssue GetIssue(int id);
        List<MyIssue> GetOpenIssuesByAssignee(string empno);
        int InsertIssue(MeetingIssue issue);
        bool UpdateIssue(MeetingIssue issue);
        bool DeleteIssue(int id);
        bool ReorderIssues(int meetingId, List<int> orderedIssueIds);

        // 進度
        IssueProgress GetProgress(int id);
        int InsertProgress(IssueProgress progress);
        bool UpdateProgress(IssueProgress progress);
        bool DeleteProgress(int id);
    }
}
