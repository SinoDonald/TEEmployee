using System;
using System.Collections.Generic;
using System.Web.Mvc;
using TEEmployee.Filters;
using TEEmployee.Models;
using TEEmployee.Models.Meeting;

namespace TEEmployee.Controllers
{
    /// <summary>
    /// 會議追蹤議題。
    /// 所有權限 (成員／管理者／負責人) 都在 MeetingService 檢查，前端隱藏按鈕只是方便。
    /// </summary>
    [MyAuthorize]
    public class MeetingController : Controller
    {
        private MeetingService _service;

        public MeetingController()
        {
            _service = new MeetingService();
        }

        private string Empno
        {
            get { return Session["empno"].ToString(); }
        }

        // GET: Meeting  — 會議列表 (卡片)
        public ActionResult Index()
        {
            return View();
        }

        // GET: Meeting/Issues/5  — 單一會議的追蹤議題
        public ActionResult Issues(int? id)
        {
            if (id == null) return RedirectToAction("Index");
            ViewBag.MeetingId = id.Value;
            return View();
        }

        /* =======================================
                        Web api
          ====================================== */

        [HttpPost]
        public JsonResult GetUsers()
        {
            return Json(_service.GetUsers());
        }

        [HttpPost]
        public JsonResult GetMe()
        {
            return Json(_service.GetMe(Empno));
        }

        // 會議
        [HttpPost]
        public JsonResult GetMeetingSummaries()
        {
            return Json(_service.GetMeetingSummaries(Empno));
        }

        [HttpPost]
        public JsonResult GetMyOpenIssues()
        {
            return Json(_service.GetMyOpenIssues(Empno));
        }

        [HttpPost]
        public JsonResult GetMyMeetings(bool includeArchived = false)
        {
            return Json(_service.GetMyMeetings(Empno, includeArchived));
        }

        [HttpPost]
        public JsonResult GetMeeting(int id)
        {
            return Json(_service.GetMeeting(id, Empno));      // 非成員回傳 null
        }

        [HttpPost]
        public JsonResult CreateMeeting(string name)
        {
            return Json(_service.CreateMeeting(name, Empno));
        }

        [HttpPost]
        public JsonResult UpdateMeeting(int id, string name)
        {
            return Json(_service.UpdateMeeting(id, name, Empno));
        }

        [HttpPost]
        public JsonResult SetArchived(int id, bool archived)
        {
            return Json(_service.SetArchived(id, archived, Empno));
        }

        [HttpPost]
        public JsonResult DeleteMeeting(int id)
        {
            return Json(_service.DeleteMeeting(id, Empno));
        }

        // 成員 (限管理者)
        [HttpPost]
        public JsonResult AddMember(int meetingId, string empno, bool isManager = false)
        {
            return Json(_service.AddMember(meetingId, empno, isManager, Empno));
        }

        [HttpPost]
        public JsonResult SetManager(int meetingId, string empno, bool isManager)
        {
            return Json(_service.SetManager(meetingId, empno, isManager, Empno));
        }

        [HttpPost]
        public JsonResult RemoveMember(int meetingId, string empno)
        {
            return Json(_service.RemoveMember(meetingId, empno, Empno));
        }

        // 分類 (限管理者)
        [HttpPost]
        public JsonResult AddCategory(int meetingId, string name)
        {
            return Json(_service.AddCategory(meetingId, name, Empno));
        }

        [HttpPost]
        public JsonResult RenameCategory(int id, string name)
        {
            return Json(_service.RenameCategory(id, name, Empno));
        }

        [HttpPost]
        public JsonResult DeleteCategory(int id)
        {
            return Json(_service.DeleteCategory(id, Empno));
        }

        // 議題 (限管理者)
        [HttpPost]
        public JsonResult AddIssue(MeetingIssue issue)
        {
            return Json(_service.AddIssue(issue, Empno));
        }

        [HttpPost]
        public JsonResult UpdateIssue(MeetingIssue issue)
        {
            return Json(_service.UpdateIssue(issue, Empno));
        }

        [HttpPost]
        public JsonResult DeleteIssue(int id)
        {
            return Json(_service.DeleteIssue(id, Empno));
        }

        [HttpPost]
        public JsonResult ReorderIssues(int meetingId, List<int> ids)
        {
            return Json(_service.ReorderIssues(meetingId, ids, Empno));
        }

        // 進度 (新增限負責人；修改／刪除限負責人本人填寫的進度)
        // 用 IssueProgress 物件接收，content 有 [AllowHtml]，可輸入 < > 等字元
        [HttpPost]
        public JsonResult AddProgress(IssueProgress progress)
        {
            if (progress == null) return Json(0);
            return Json(_service.AddProgress(progress.issue_id, progress.content, Empno));
        }

        [HttpPost]
        public JsonResult UpdateProgress(IssueProgress progress)
        {
            if (progress == null) return Json(false);
            return Json(_service.UpdateProgress(progress.id, progress.content, Empno));
        }

        [HttpPost]
        public JsonResult DeleteProgress(int id)
        {
            return Json(_service.DeleteProgress(id, Empno));
        }

        protected override void Dispose(bool disposing)
        {
            _service.Dispose();
            base.Dispose(disposing);
        }
    }
}
