// 會議追蹤議題
//   MeetingListCtrl   → Views/Meeting/Index.cshtml  (會議卡片列表)
//   MeetingIssuesCtrl → Views/Meeting/Issues.cshtml (單一會議的追蹤議題)
var app = angular.module('app', []);

app.run(['$http', function ($http) {
    $http.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';
}]);

/* ───────────────────────── API ───────────────────────── */
app.service('meetingApi', ['$http', function ($http) {
    // <base href> 指向網站根目錄，所以用相對路徑即可
    const post = (action, o) => $http.post('Meeting/' + action, o || {}).then(ret => ret.data);

    [
        'GetMe', 'GetUsers',
        'GetMeetingSummaries', 'GetMyOpenIssues', 'GetMeeting', 'CreateMeeting', 'UpdateMeeting', 'SetArchived', 'DeleteMeeting',
        'AddMember', 'SetManager', 'RemoveMember',
        'AddCategory', 'RenameCategory', 'DeleteCategory',
        'AddIssue', 'UpdateIssue', 'DeleteIssue', 'ReorderIssues',
        'AddProgress', 'UpdateProgress', 'DeleteProgress',
    ].forEach(name => { this[name] = (o) => post(name, o); });
}]);

/* ───────────────────────── 共用小工具 ───────────────────────── */
app.factory('mt', ['$timeout', function ($timeout) {
    // 頭像只用灰階＋Claude 橘
    const palette = ['#1f1f1f', '#4a4a4a', '#6b6b6b', '#8a8a8a', '#d97757', '#c15f3c', '#5a5a5a', '#e0906f'];

    const mt = {
        statusOptions: [
            { value: 0, label: '持續追蹤' },
            { value: 1, label: '建議結案' },
            { value: 2, label: '結案' },
        ],
        statusLabel: (v) => (mt.statusOptions.find(x => x.value === v) || {}).label,

        // 頭像：取姓名最後一個字 (同 IssueV2)，顏色依員編固定
        initial: (name) => (name || '?').slice(-1),
        color: (key) => {
            const s = String(key || '');
            // FNV-1a：員編只差一兩碼時顏色也會分散
            let h = 2166136261;
            for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
            h = (h ^ (h >>> 13)) >>> 0;
            return palette[h % palette.length];
        },

        today: () => {
            const d = new Date();
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        },
        // 'yyyy-MM-dd HH:mm:ss' → 今年：'M/d HH:mm'；其他年：'yyyy/M/d'
        shortTime: (s) => {
            if (!s) return '';
            const parts = s.split(' ');
            const ymd = parts[0].split('-').map(Number);
            const thisYear = new Date().getFullYear() === ymd[0];
            return thisYear ? (ymd[1] + '/' + ymd[2] + (parts[1] ? ' ' + parts[1].slice(0, 5) : '')) : (ymd[0] + '/' + ymd[1] + '/' + ymd[2]);
        },

        // Toast
        toast: { show: false, text: '', error: false },
        notify: (text, error) => {
            mt.toast.text = text;
            mt.toast.error = !!error;
            mt.toast.show = true;
            if (mt._t) $timeout.cancel(mt._t);
            mt._t = $timeout(() => { mt.toast.show = false; }, 2200);
        },
        // API 回傳 false / 0 / null 視為失敗
        ok: (data) => !(data === false || data === 0 || data === null || data === undefined),

        // focusId：視窗完全顯示後才聚焦。Bootstrap 在動畫結束時會把焦點移到視窗本身，
        // 用計時器提早聚焦會被搶走，造成輸入框「閃一下」。
        modal: (id, action, focusId) => {
            const $m = $('#' + id);
            if (focusId) {
                $m.one('shown.bs.modal', () => {
                    const el = document.getElementById(focusId);
                    if (el) el.focus();
                });
            }
            $m.modal(action || 'show');
        },
    };
    return mt;
}]);

/* 表格列拖曳排序：mt-drag-row="issue" mt-on-drop="moveIssue(dragId, targetId, after)" */
app.directive('mtDragRow', [function () {
    let dragId = null;
    return {
        restrict: 'A',
        link: function (scope, el, attrs) {
            const row = el[0];
            const clear = () => row.classList.remove('mt-drag-over-top', 'mt-drag-over-bottom');
            const isAfter = (e) => {
                const r = row.getBoundingClientRect();
                return e.clientY > r.top + r.height / 2;
            };

            // 只有按住把手時才可拖曳，避免影響「點整列開啟編輯」
            row.addEventListener('mousedown', (e) => { row.draggable = !!e.target.closest('.mt-handle'); });
            row.addEventListener('dragstart', (e) => {
                dragId = scope.$eval(attrs.mtDragRow).id;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(dragId));
                row.classList.add('mt-dragging');
            });
            row.addEventListener('dragend', () => { row.classList.remove('mt-dragging'); row.draggable = false; dragId = null; });
            row.addEventListener('dragover', (e) => {
                if (dragId === null) return;
                e.preventDefault();
                clear();
                row.classList.add(isAfter(e) ? 'mt-drag-over-bottom' : 'mt-drag-over-top');
            });
            row.addEventListener('dragleave', clear);
            row.addEventListener('drop', (e) => {
                e.preventDefault();
                clear();
                const targetId = scope.$eval(attrs.mtDragRow).id;
                const from = dragId;
                const after = isAfter(e);
                if (from === null || from === targetId) return;
                scope.$apply(() => scope.$eval(attrs.mtOnDrop, { dragId: from, targetId: targetId, after: after }));
            });
        }
    };
}]);

/* Enter 送出 (Shift+Enter 換行，中文選字中不觸發)：mt-enter="save()" */
app.directive('mtEnter', [function () {
    return {
        restrict: 'A',
        link: function (scope, el, attrs) {
            el.on('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    scope.$apply(attrs.mtEnter);
                }
            });
        }
    };
}]);

/* Ctrl+Enter (Mac：⌘+Enter) 送出，一般 Enter 換行：mt-ctrl-enter="save()" */
app.directive('mtCtrlEnter', [function () {
    return {
        restrict: 'A',
        link: function (scope, el, attrs) {
            el.on('keydown', (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
                    e.preventDefault();
                    scope.$apply(attrs.mtCtrlEnter);
                }
            });
        }
    };
}]);

/* ───────────────────────── 會議列表 ───────────────────────── */
app.controller('MeetingListCtrl', ['$scope', '$window', 'meetingApi', 'mt', function ($scope, $window, api, mt) {
    $scope.mt = mt;
    $scope.loading = true;
    $scope.meetings = [];
    $scope.tab = 'active';           // active | archived
    $scope.keyword = '';
    $scope.form = { name: '' };
    $scope.editing = null;           // 改名中的會議

    $scope.load = () => {
        api.GetMeetingSummaries().then((data) => {
            $scope.meetings = data || [];
            $scope.loading = false;
        }, () => { $scope.loading = false; mt.notify('載入失敗', true); });
    };
    $scope.load();

    // 分頁：會議 (預設) / 我負責的議題。記在網址 #mine，從議題頁按「上一頁」會回到同一個分頁
    $scope.view = $window.location.hash === '#mine' ? 'mine' : 'meetings';
    $scope.setView = (v) => {
        $scope.view = v;
        // 要寫完整路徑：頁面有 <base href>，只寫 '#mine' 會被解析成網站根目錄
        const here = $window.location.pathname + $window.location.search;
        $window.history.replaceState(null, '', v === 'mine' ? here + '#mine' : here);
    };

    // 「只看我管理的」
    $scope.filter = { managerOnly: false };
    const isMine = (m) => !$scope.filter.managerOnly || m.is_manager;
    const inTab = (m, tab) => tab === 'archived' ? m.archived : !m.archived;

    $scope.countOf = (tab) => $scope.meetings.filter(m => inTab(m, tab) && isMine(m)).length;

    $scope.visible = () => {
        const k = ($scope.keyword || '').trim().toLowerCase();
        return $scope.meetings
            .filter(m => inTab(m, $scope.tab) && isMine(m))
            .filter(m => !k || m.name.toLowerCase().includes(k) || m.members.some(x => (x.name || '').includes(k)));
    };

    // ── 我負責的議題 (依期限分組) ──
    let groupCache = null;
    $scope.myLoading = true;
    $scope.myIssues = [];
    api.GetMyOpenIssues().then((data) => {
        $scope.myIssues = data || [];
        $scope.myLoading = false;
        groupCache = null;
    }, () => { $scope.myLoading = false; });

    const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
    const daysLeft = (s) => {
        const p = String(s).slice(0, 10).split('-').map(Number);
        return Math.round((new Date(p[0], p[1] - 1, p[2]) - today()) / 86400000);
    };
    $scope.dueDay = (s) => { const p = String(s).slice(5, 10).split('-'); return +p[0] + '/' + +p[1]; };
    $scope.dueRel = (i) => {
        if (!i.due_date) return '未設期限';
        const n = daysLeft(i.due_date);
        return n < 0 ? '逾期 ' + (-n) + ' 天' : n === 0 ? '今天到期' : '還有 ' + n + ' 天';
    };
    $scope.myOverdueCount = () => $scope.myIssues.filter(i => i.due_date && daysLeft(i.due_date) < 0).length;
    $scope.me = {};
    api.GetMe().then((me) => { $scope.me = me || {}; });
    $scope.coAssignees = (i) => i.assignees.filter(a => a.empno !== $scope.me.empno).map(a => a.name).join('、');

    // 分組結果快取起來 (groupCache)，避免 ng-repeat 每次 digest 產生新陣列
    const GROUPS = [
        { key: 'overdue', label: '已逾期' },
        { key: 'soon', label: '7 天內到期' },
        { key: 'later', label: '之後' },
        { key: 'none', label: '未設期限' },
    ];
    $scope.myGroups = () => {
        if (groupCache) return groupCache;
        const keyOf = (i) => {
            if (!i.due_date) return 'none';
            const n = daysLeft(i.due_date);
            return n < 0 ? 'overdue' : n <= 7 ? 'soon' : 'later';
        };
        groupCache = GROUPS.map(g => ({ key: g.key, label: g.label, items: $scope.myIssues.filter(i => keyOf(i) === g.key) }))
            .filter(g => g.items.length);
        return groupCache;
    };

    $scope.goIssue = (i) => { $window.location.href = 'Meeting/Issues/' + i.meeting_id; };
    $scope.writeProgress = (i, e) => {
        if (e) e.stopPropagation();
        $window.location.href = 'Meeting/Issues/' + i.meeting_id + '?progress=' + i.id;
    };

    $scope.total = (m) => m.stats.tracking + m.stats.suggest_close + m.stats.closed;
    $scope.pct = (m, n) => $scope.total(m) ? (n * 100 / $scope.total(m)) + '%' : '0%';
    $scope.managers = (m) => m.members.filter(x => x.is_manager).map(x => x.name).join('、');

    // 點卡片開啟會議；點右上角選單 (⋮) 時不開啟
    $scope.open = (m, e) => {
        if (e && e.target.closest('.dropdown')) return;
        $window.location.href = 'Meeting/Issues/' + m.id;
    };

    // 新增
    $scope.showCreate = () => {
        $scope.form = { name: '' };
        mt.modal('mtCreateModal', 'show', 'mtCreateName');
    };
    $scope.create = () => {
        if (!($scope.form.name || '').trim()) return;
        api.CreateMeeting({ name: $scope.form.name }).then((id) => {
            if (!mt.ok(id)) return mt.notify('新增失敗', true);
            mt.modal('mtCreateModal', 'hide');
            $window.location.href = 'Meeting/Issues/' + id;
        });
    };

    // 改名
    $scope.showRename = (m) => {
        $scope.editing = { id: m.id, name: m.name };
        mt.modal('mtRenameModal');
    };
    $scope.rename = () => {
        if (!($scope.editing.name || '').trim()) return;
        api.UpdateMeeting($scope.editing).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('改名失敗', true);
            mt.modal('mtRenameModal', 'hide');
            mt.notify('已更新會議名稱');
            $scope.load();
        });
    };

    // 封存 / 取消封存
    $scope.toggleArchived = (m) => {
        api.SetArchived({ id: m.id, archived: !m.archived }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('操作失敗', true);
            mt.notify(m.archived ? '已取消封存「' + m.name + '」' : '已封存「' + m.name + '」');
            $scope.load();
        });
    };

    // 刪除
    $scope.remove = (m) => {
        if (!confirm('確定刪除會議「' + m.name + '」？\n所有議題與進度都會一併刪除，無法復原。')) return;
        api.DeleteMeeting({ id: m.id }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('刪除失敗', true);
            mt.notify('已刪除');
            $scope.load();
        });
    };
}]);

/* ───────────────────────── 會議追蹤議題 ───────────────────────── */
app.controller('MeetingIssuesCtrl', ['$scope', 'meetingApi', 'mt', function ($scope, api, mt) {
    $scope.mt = mt;
    $scope.loading = true;
    $scope.meeting = null;
    $scope.me = {};
    $scope.users = [];

    const defaultFilter = () => ({ status: 'open', category: '', keyword: '', mine: false });   // status: open | 0 | 1 | 2 | all
    $scope.filter = defaultFilter();

    let meetingId = 0;
    $scope.init = (id) => {
        meetingId = id;
        const pMe = api.GetMe().then((me) => { $scope.me = me || {}; });
        const pLoad = $scope.load();
        // 從首頁「填寫進度」連過來 (?progress=議題id)：兩者都載入後直接開啟進度視窗
        pMe.then(() => pLoad).then(openProgressFromUrl);
    };
    const openProgressFromUrl = () => {
        const m = /[?&]progress=(\d+)/.exec(window.location.search);
        if (!m || !$scope.meeting) return;
        // 用過就從網址拿掉，重新整理時不會再跳出來
        window.history.replaceState(null, '', window.location.pathname);
        const issue = $scope.meeting.issues.find(x => x.id === Number(m[1]));
        if (issue) $scope.openProgress(issue, 'add');
    };

    $scope.load = () => {
        return api.GetMeeting({ id: meetingId }).then((data) => {
            $scope.loading = false;
            $scope.meeting = data;
            // 編輯視窗開著時，讓它指向重新載入後的同一筆議題
            if (data && $scope.edit && $scope.edit.id) {
                $scope.edit.source = data.issues.find(x => x.id === $scope.edit.id) || null;
            }
        }, () => { $scope.loading = false; mt.notify('載入失敗', true); });
    };

    // ───────── 篩選 ─────────
    const isOverdue = (i) => i.status !== 2 && !!i.due_date && i.due_date < mt.today();
    const isSoon = (i) => {
        if (i.status === 2 || !i.due_date || isOverdue(i)) return false;
        const diff = (new Date(i.due_date + 'T00:00:00') - new Date(mt.today() + 'T00:00:00')) / 86400000;
        return diff <= 7;
    };
    $scope.isOverdue = isOverdue;
    $scope.isSoon = isSoon;

    const matchStatus = (i, s) => s === 'all' ? true : s === 'open' ? i.status !== 2 : i.status === Number(s);

    $scope.count = (s) => $scope.meeting ? $scope.meeting.issues.filter(i => matchStatus(i, s)).length : 0;
    $scope.overdueCount = () => $scope.meeting ? $scope.meeting.issues.filter(isOverdue).length : 0;

    $scope.visibleIssues = () => {
        if (!$scope.meeting) return [];
        const f = $scope.filter;
        const k = (f.keyword || '').trim().toLowerCase();
        return $scope.meeting.issues.filter(i =>
            matchStatus(i, f.status) &&
            (f.category === '' || (f.category === 'none' ? i.category_id == null : i.category_id === Number(f.category))) &&
            (!f.mine || i.assignees.some(a => a.empno === $scope.me.empno)) &&
            (!k || (i.name || '').toLowerCase().includes(k) || (i.content || '').toLowerCase().includes(k) ||
                i.progresses.some(p => (p.content || '').toLowerCase().includes(k)))
        );
    };
    $scope.hasFilter = () => {
        const f = $scope.filter;
        return f.category !== '' || !!f.keyword || f.mine || f.status !== 'open';
    };
    $scope.clearFilter = () => { $scope.filter = defaultFilter(); };

    $scope.categoryName = (id) => {
        if (!$scope.meeting || id == null) return null;
        const c = $scope.meeting.categories.find(x => x.id === id);
        return c ? c.name : null;
    };
    $scope.assigneeNames = (i) => i.assignees.map(a => a.name).join('、');
    $scope.isManager = () => !!$scope.meeting && $scope.meeting.members.some(x => x.empno === $scope.me.empno && x.is_manager);

    // ───────── 拖曳排序 ─────────
    // 在 (可能經過篩選的) 畫面上拖曳，換算成完整清單的新順序後送出
    $scope.moveIssue = (dragId, targetId, after) => {
        const ids = $scope.meeting.issues.map(x => x.id).filter(id => id !== dragId);
        let idx = ids.indexOf(targetId);
        if (after) idx++;
        ids.splice(idx, 0, dragId);

        // 先在畫面上排好，再送後端
        const byId = {};
        $scope.meeting.issues.forEach(x => { byId[x.id] = x; });
        $scope.meeting.issues = ids.map((id, n) => { byId[id].sort_order = n + 1; return byId[id]; });

        api.ReorderIssues({ meetingId: meetingId, ids: ids }).then((ok) => {
            if (!mt.ok(ok)) mt.notify('排序儲存失敗', true);
            $scope.load();
        });
    };

    // ───────── 議題 編輯視窗 ─────────
    $scope.edit = null;

    const toDate = (s) => s ? new Date(s + 'T00:00:00') : null;
    const fromDate = (d) => d ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : null;

    $scope.newIssue = () => {
        $scope.edit = { id: 0, name: '', content: '', category_id: null, status: 0, dueDate: null, assignees: {}, source: null };
        mt.modal('mtIssueModal', 'show', 'mtIssueName');
    };

    $scope.openIssue = (i) => {
        if (!$scope.isManager()) return;      // 議題只有會議管理者可以編輯
        const map = {};
        i.assignees.forEach(a => { map[a.empno] = true; });
        $scope.edit = {
            id: i.id, name: i.name, content: i.content || '', category_id: i.category_id, status: i.status,
            dueDate: toDate(i.due_date), assignees: map, source: i,
        };
        mt.modal('mtIssueModal');
    };

    $scope.toggleAssignee = (empno) => { $scope.edit.assignees[empno] = !$scope.edit.assignees[empno]; };

    $scope.saveIssue = () => {
        const e = $scope.edit;
        if (!e.name || !e.name.trim()) return mt.notify('請輸入議題名稱', true);

        const issue = {
            id: e.id, meeting_id: meetingId,
            name: e.name, content: e.content, category_id: e.category_id, status: e.status,
            due_date: fromDate(e.dueDate),
            assignees: Object.keys(e.assignees).filter(k => e.assignees[k]).map(k => ({ empno: k })),
        };

        const done = () => {
            mt.modal('mtIssueModal', 'hide');
            mt.notify(e.id ? '已儲存' : '已新增議題');
            $scope.edit = null;
            $scope.load();
        };

        const req = e.id ? api.UpdateIssue({ issue: issue }) : api.AddIssue({ issue: issue });
        req.then((ret) => {
            if (!mt.ok(ret)) return mt.notify('儲存失敗', true);
            done();
        });
    };

    $scope.deleteIssue = () => {
        const e = $scope.edit;
        if (!confirm('確定刪除議題「' + e.name + '」？\n所有進度紀錄會一併刪除。')) return;
        api.DeleteIssue({ id: e.id }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('刪除失敗', true);
            mt.modal('mtIssueModal', 'hide');
            mt.notify('已刪除議題');
            $scope.edit = null;
            $scope.load();
        });
    };

    // ───────── 辦理進度 視窗 (由表格「最新進度」欄開啟) ─────────
    // pg = { issueId, editId (null = 新增), content }
    $scope.pg = null;
    $scope.pgIssue = () => ($scope.pg && $scope.meeting) ? $scope.meeting.issues.find(x => x.id === $scope.pg.issueId) : null;
    // 只有議題負責人可以新增／修改／刪除進度 (後端也會檢查)
    $scope.canEditProgress = () => {
        const i = $scope.pgIssue();
        return !!i && i.assignees.some(a => a.empno === $scope.me.empno);
    };
    // 負責人只能修改／刪除自己填寫的進度
    $scope.canChangeProgress = (p) => $scope.canEditProgress() && p.empno === $scope.me.empno;
    $scope.pgEditing = () => {
        const i = $scope.pgIssue();
        return (i && $scope.pg.editId) ? (i.progresses.find(x => x.id === $scope.pg.editId) || {}) : {};
    };

    // mode: 'add' 新增一筆；'edit' 修改最新一筆
    $scope.openProgress = (i, mode, $event) => {
        if ($event) $event.stopPropagation();       // 不要觸發整列的「編輯議題」
        const latest = i.progresses[0];
        $scope.pg = (mode === 'edit' && latest)
            ? { issueId: i.id, editId: latest.id, content: latest.content }
            : { issueId: i.id, editId: null, content: '' };
        // 非負責人只能查看，不聚焦輸入框
        mt.modal('mtProgressModal', 'show', $scope.canEditProgress() ? 'mtProgressText' : null);
    };
    $scope.startEditProgress = (p) => {
        $scope.pg.editId = p.id;
        $scope.pg.content = p.content;
        document.getElementById('mtProgressText').focus();
    };
    $scope.startAddProgress = () => {
        $scope.pg.editId = null;
        $scope.pg.content = '';
        document.getElementById('mtProgressText').focus();
    };

    // 儲存後不關閉視窗：清空輸入框、回到「新增」模式，下方進度紀錄隨重新載入更新
    $scope.saveProgress = () => {
        const pg = $scope.pg;
        if (!pg || pg.saving || !pg.content || !pg.content.trim()) return;   // saving：避免連按 Ctrl+Enter 重複送出
        const wasEdit = !!pg.editId;
        pg.saving = true;
        const req = wasEdit
            ? api.UpdateProgress({ progress: { id: pg.editId, content: pg.content } })
            : api.AddProgress({ progress: { issue_id: pg.issueId, content: pg.content } });
        req.then((ret) => {
            pg.saving = false;
            if (!mt.ok(ret)) return mt.notify(wasEdit ? '修改失敗' : '新增進度失敗', true);
            mt.notify(wasEdit ? '已修改進度' : '已新增進度');
            pg.editId = null;
            pg.content = '';
            $scope.load();
            const box = document.getElementById('mtProgressText');
            if (box) box.focus();
        }, () => { pg.saving = false; mt.notify('儲存失敗', true); });
    };

    $scope.deleteProgress = (p) => {
        if (!confirm('刪除這筆進度？')) return;
        api.DeleteProgress({ id: p.id }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('刪除失敗', true);
            if ($scope.pg && $scope.pg.editId === p.id) { $scope.pg.editId = null; $scope.pg.content = ''; }
            mt.notify('已刪除進度');
            $scope.load();
        });
    };

    // ───────── 成員 ─────────
    // memberForm：q 搜尋文字、open 下拉是否展開、idx 鍵盤選取位置
    const emptyMemberForm = () => ({ q: '', open: false, idx: 0 });
    $scope.memberForm = emptyMemberForm();
    $scope.showMembers = () => {
        if (!$scope.users.length) api.GetUsers().then((u) => { $scope.users = u || []; });
        $scope.memberForm = emptyMemberForm();
        mt.modal('mtMemberModal');
    };

    // 搜尋員編 (開頭符合) 或姓名 (包含)，排除已是成員者，最多 20 筆
    let pickerCache = { key: null, list: [] };
    $scope.pickerResults = () => {
        if (!$scope.meeting) return [];
        const q = ($scope.memberForm.q || '').trim().toLowerCase();
        const key = q + '|' + $scope.meeting.members.length + '|' + $scope.users.length;
        if (pickerCache.key === key) return pickerCache.list;          // 避免 digest 每次產生新陣列
        const list = !q ? [] : $scope.users
            .filter(u => !$scope.meeting.members.some(m => m.empno === u.empno))
            .filter(u => u.empno.toLowerCase().startsWith(q) || (u.name || '').toLowerCase().includes(q))
            .slice(0, 20);
        pickerCache = { key: key, list: list };
        return list;
    };

    // ↑↓ 選擇、Enter 加入、Esc 收合
    $scope.pickerKey = (e) => {
        const list = $scope.pickerResults();
        const f = $scope.memberForm;
        if (e.key === 'ArrowDown') { e.preventDefault(); f.open = true; f.idx = Math.min(f.idx + 1, list.length - 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); f.idx = Math.max(f.idx - 1, 0); }
        else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (list[f.idx]) $scope.addMember(list[f.idx]); }
        else if (e.key === 'Escape') { if (f.open) { e.preventDefault(); e.stopPropagation(); f.open = false; } }
    };

    // 新成員一律為一般成員，管理者在下方清單切換
    $scope.addMember = (u) => {
        api.AddMember({ meetingId: meetingId, empno: u.empno, isManager: false }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('加入失敗', true);
            mt.notify('已加入 ' + u.name);
            $scope.memberForm = emptyMemberForm();
            $scope.memberForm.open = true;
            $scope.load();
        });
    };
    // 會議至少要有一位管理者：唯一的管理者不能取消自己的管理者身分，也不能被移出
    $scope.isOnlyManager = (m) => m.is_manager && $scope.meeting.members.filter(x => x.is_manager).length === 1;
    // 切換管理者前先確認；取消確認時用 preventDefault 讓開關維持原狀
    $scope.toggleManager = (m, $event) => {
        if ($scope.isOnlyManager(m)) {
            if ($event) $event.preventDefault();
            return mt.notify('會議至少需要一位管理者', true);
        }
        const isSelf = m.empno === $scope.me.empno;
        const msg = !m.is_manager
            ? '確定將 ' + m.name + ' 設為管理者？\n管理者可以管理成員、分類與所有議題。'
            : isSelf
                ? '確定取消自己的管理者身分？\n取消後你將無法再管理此會議的成員、分類與議題。'
                : '確定取消 ' + m.name + ' 的管理者身分？';
        if (!confirm(msg)) {
            if ($event) $event.preventDefault();
            return;
        }
        api.SetManager({ meetingId: meetingId, empno: m.empno, isManager: !m.is_manager }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('操作失敗', true);
            $scope.load();
        });
    };
    $scope.removeMember = (m) => {
        if ($scope.isOnlyManager(m)) return mt.notify('唯一的管理者不能移出會議', true);
        if (!confirm('將 ' + m.name + ' 移出會議？\n他在此會議負責的議題會取消指派。')) return;
        api.RemoveMember({ meetingId: meetingId, empno: m.empno }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('移除失敗', true);
            $scope.load();
        });
    };

    // ───────── 分類 ─────────
    $scope.categoryForm = { name: '' };
    $scope.categoryEdit = null;
    $scope.showCategories = () => {
        $scope.categoryForm = { name: '' };
        $scope.categoryEdit = null;
        mt.modal('mtCategoryModal');
    };
    $scope.categoryUsage = (c) => $scope.meeting.issues.filter(i => i.category_id === c.id).length;
    $scope.addCategory = () => {
        const name = ($scope.categoryForm.name || '').trim();
        if (!name) return;
        api.AddCategory({ meetingId: meetingId, name: name }).then((id) => {
            if (!mt.ok(id)) return mt.notify('新增失敗 (名稱可能重複)', true);
            $scope.categoryForm.name = '';
            $scope.load();
        });
    };
    $scope.startEditCategory = (c) => { $scope.categoryEdit = { id: c.id, name: c.name }; };
    $scope.cancelEditCategory = () => { $scope.categoryEdit = null; };
    $scope.saveCategory = () => {
        const ce = $scope.categoryEdit;
        if (!ce.name || !ce.name.trim()) return;
        api.RenameCategory(ce).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('改名失敗 (名稱可能重複)', true);
            $scope.categoryEdit = null;
            $scope.load();
        });
    };
    $scope.deleteCategory = (c) => {
        const n = $scope.categoryUsage(c);
        if (!confirm('刪除分類「' + c.name + '」？' + (n ? '\n有 ' + n + ' 個議題使用此分類，將變成未分類。' : ''))) return;
        api.DeleteCategory({ id: c.id }).then((ok) => {
            if (!mt.ok(ok)) return mt.notify('刪除失敗', true);
            if ($scope.filter.category === String(c.id)) $scope.filter.category = '';
            $scope.load();
        });
    };
}]);
