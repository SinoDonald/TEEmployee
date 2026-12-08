var app = angular.module('app', []);

app.run(['$http', '$window', function ($http, $window) {
    $http.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';
    $http.defaults.headers.common['__RequestVerificationToken'] = $('input[name=__RequestVerificationToken]').val();
}]);

app.service('appService', ['$http', function ($http) {

    this.InsertProjectItem = (o) => {
        return $http.post('Home/InsertProjectItem', o);
    };

    this.GetAllEmployees = function (o) {
        return $http.post('Assessment/GetAllEmployees', o);
    };

    this.InsertUserExtra = function (o) {
        return $http.post('Home/InsertUserExtra', o);
    };

    this.CreateMonthlyRecord = function (o) {
        return $http.post('Home/CreateMonthlyRecord', o);
    };

    this.UpdateUser = function (o) {
        return $http.post('Home/UpdateUser', o);
    };

    this.UpdateAllPercentComplete = function (o) {
        return $http.post('Home/UpdateAllPercentComplete', o);
    };

    this.InsertKpiModels = function (o) {
        return $http.post('GKpi/InsertKpiModels', o);
    };

    this.DeleteKpiModels = function (o) {
        return $http.post('GKpi/DeleteKpiModels', o);
    };

    this.DeleteSolitaryKpiModels = function (o) {
        return $http.post('GKpi/DeleteSolitaryKpiModels', o);
    };

    this.DeleteAssessemnt = function (o) {
        return $http.post('Assessment/DeleteAll', o);
    };

    this.DeleteProfession = function (o) {
        return $http.post('Profession/DeleteAll', o);
    };

    this.DeleteGSchedule = function (o) {
        return $http.post('GSchedule/DeleteAll', o);
    };

    this.DeletePromotion = function (o) {
        return $http.post('Promotion/DeleteAll', o);
    };

    this.DeleteTasklog = function (o) {
        return $http.post('Tasklog/DeleteAll', o);
    };

    this.DeleteForum = function (o) {
        return $http.post('Forum/DeleteAll', o);
    };

    this.DeleteKpi = function (o) {
        return $http.post('GKpi/DeleteAll', o);
    };

    this.DeleteGEducation = function (o) {
        return $http.post('GEducation/DeleteAll', o);
    };

    this.DeleteBallot = function (o) {
        return $http.post('Ballot/DeleteAll', o);
    };
    // =================== 培文 ===================

    // 刪除群組規劃
    this.DeleteGroupPlan = function (o) {
        return $http.post('GSchedule/DeleteGroupPlan', o);
    };

    // 刪除個人規劃
    this.DeletePersonalPlan = function (o) {
        return $http.post('GSchedule/DeletePersonalPlan', o);
    };

    // 刪除人才資料庫
    this.DeleteTalent = function (o) {
        return $http.post('Talent/DeleteTalent', o);
    };

    // 更新通知
    this.UpdateNotify = function (o) {
        return $http.post('Home/UpdateNotify', o);
    };
    // 檢視user.db
    this.ReviewUserDB = (o) => {
        return $http.post('Home/ReviewUserDB', o);
    };
    //// 人才培訓資料庫
    //this.TalentUpdate = function (o) {
    //    return $http.post('Home/TalentUpdate', o);
    //};
    this.OneTimeSQL = (o) => {
        //return $http.post('Tasklog/AddCustomOrderColumn', o);
        //return $http.post('Tasklog/InsertCustomUser', o);
        // return $http.post('GKpi/UpdateCustomField', o);
        return $http.post('IssueV2/AlterTableAddProjectFinishedColumn', o);
    };

    // this.OneTimeSQL2 = (o) => {
    //     return $http.post('Tasklog/AddCustomGroupFourColumn', o);
    // };

    // this.OneTimeSQL3 = (o) => {
    //     return $http.post('Talent/AddCustomGroupFourColumn', o);
    // };

    //this.OneTimeSQL2 = (o) => {        
    //    return $http.post('Tasklog/AddGenerateScheduleColumn', o);
    //};
}]);

app.controller('AdminCtrl', ['$scope', '$window', 'appService', '$rootScope', function ($scope, $window, appService, $rootScope) {

    // ======================================================================
    // 共用：顯示執行結果（成功 / 失敗原因 / 權限不足）
    //   後端新版 API 回傳 { ok, message }；舊版 API 回傳 true / false
    //   window.admResult 定義在 Admin.cshtml (Toast + 本頁操作紀錄)，沒有時改用 alert
    // ======================================================================
    function showResult(action, ok, message) {
        if (typeof $window.admResult === 'function') $window.admResult(action, ok, message);
        else alert((ok ? '✓ ' : '✗ ') + action + '：' + message);
    }

    function parseResult(data, okText, failText) {
        if (data && typeof data === 'object' && 'ok' in data) {
            return { ok: !!data.ok, message: data.message || (data.ok ? okText : failText) };
        }
        if (data === true || data === 'True' || data === 'true') return { ok: true, message: okText };
        if (data === false || data === 'False' || data === 'false' || data === null || data === undefined || data === '') {
            return { ok: false, message: failText };
        }
        return { ok: true, message: String(data) };
    }

    function httpError(ret) {
        if (!ret) return '連線失敗';
        if (ret.status === 401 || ret.status === 403) return '權限不足或登入已逾時，請重新整理頁面';
        if (ret.status === 404) return '找不到此功能（伺服器可能尚未更新）';
        return '伺服器錯誤 (HTTP ' + ret.status + ')';
    }

    // 執行中狀態：按鈕顯示轉圈、避免重複按
    $scope.busy = {};

    function run(key, action, request, okText, failText, onOk) {
        if ($scope.busy[key]) return;
        $scope.busy[key] = true;
        request()
            .then((ret) => {
                const r = parseResult(ret.data, okText, failText);
                showResult(action, r.ok, r.message);
                if (r.ok && onOk) onOk(ret.data);
            })
            .catch((ret) => showResult(action, false, httpError(ret)))
            .finally(() => { $scope.busy[key] = false; });
    }

    // ======================================================================
    // 匯入組織表 (Excel)
    // ======================================================================
    const input = document.getElementById('input');   // 沒有權限時頁面不會有這個欄位
    if (input) {
        input.addEventListener('change', function () {
            const file = input.files && input.files[0];
            if (!file) return;

            if (typeof readXlsxFile !== 'function') {
                showResult('匯入組織表', false, '讀取 Excel 的元件沒有載入，請重新整理頁面');
                return;
            }

            $scope.$apply(() => { $scope.busy.org = true; });

            readXlsxFile(file).then(function (rows) {
                if (!rows || rows.length < 2 || rows[0][0] !== 'empno') {
                    $scope.$apply(() => { $scope.busy.org = false; });
                    showResult('匯入組織表', false, '檔案格式不正確：第一列第一欄標題必須是 empno，且至少要有一筆員工資料');
                    input.value = '';
                    return;
                }

                rows.shift();
                const users = [];
                const flag = (v) => v === 'Y';
                const name = (v) => (v && v.length >= 2) ? v : '';

                for (let row of rows) {
                    if (row[0] === null || row[0] === undefined || row[0] === '') continue;   // 略過空白列
                    users.push({
                        empno: Number.isInteger(row[0]) ? row[0].toString() : row[0],
                        group: name(row[9]),
                        group_one: name(row[11]),
                        group_two: name(row[13]),
                        group_three: name(row[15]),
                        group_four: name(row[17]),
                        department_manager: flag(row[8]),
                        group_manager: flag(row[10]),
                        group_one_manager: flag(row[12]),
                        group_two_manager: flag(row[14]),
                        group_three_manager: flag(row[16]),
                        group_four_manager: flag(row[18]),
                        project_manager: flag(row[19]),
                        assistant_project_manager: flag(row[20]),
                        custom_duty: row[21] ? row[21] : ''
                    });
                }

                $scope.$apply(() => { $scope.busy.org = false; });
                run('org', '匯入組織表（' + file.name + '）',
                    () => appService.InsertUserExtra({ usersJson: JSON.stringify(users) }),
                    '已匯入組織表，共 ' + users.length + ' 位員工', '匯入組織表失敗或權限不足');
                input.value = '';   // 同一個檔案可以再匯入一次
            }).catch(function () {
                $scope.$apply(() => { $scope.busy.org = false; });
                showResult('匯入組織表', false, '無法讀取這個 Excel 檔，請確認是 .xlsx 格式');
                input.value = '';
            });
        });
    }

    // ======================================================================
    // 上傳 KPI 檔
    // ======================================================================
    const kpiForm = document.getElementById('formKpiElem');   // 沒有權限時頁面不會有這個表單
    if (kpiForm) {
        kpiForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if ($scope.busy.kpi) return;

            const file = document.getElementById('kpifilepicker').files[0];
            const year = (document.getElementById('kpiyear').value || '').trim();
            if (!file) { showResult('上傳 KPI 檔', false, '請先選擇 KPI 檔'); return; }
            if (!/^\d{4}$/.test(year)) { showResult('上傳 KPI 檔', false, '請輸入 4 位數的西元年份'); return; }

            $scope.$apply(() => { $scope.busy.kpi = true; });
            try {
                // don't add '/' before MVC controller
                const response = await fetch('GKpi/UploadKpiFile', {
                    method: 'POST',
                    body: new FormData(kpiForm),
                    headers: { 'X-Requested-With': 'XMLHttpRequest' }
                });
                if (!response.ok) {
                    showResult('上傳 KPI 檔', false, httpError(response));
                } else {
                    const data = await response.json().catch(() => null);
                    const r = parseResult(data, year + ' 年 KPI 檔上傳完成', 'KPI 檔上傳失敗或權限不足');
                    showResult('上傳 KPI 檔（' + file.name + '）', r.ok, r.message);
                }
            } catch (err) {
                showResult('上傳 KPI 檔', false, '連線失敗：' + err.message);
            } finally {
                $scope.$apply(() => { $scope.busy.kpi = false; });
            }
        });
    }

    // ======================================================================
    // 更新累積進度（把行事曆目前進度複製到「上月進度」）
    // ======================================================================
    $scope.UpdateAllPercentComplete = () => {
        run('progress', '更新累積進度', () => appService.UpdateAllPercentComplete({}),
            '已更新累積進度', '更新累積進度失敗或權限不足');
    }

    // ======================================================================
    // One-time SQL
    // ======================================================================
    $scope.OneTimeSQL = (year) => {
        run('sql', 'One-time SQL', () => appService.OneTimeSQL({ year: year }),
            'One-time SQL 執行完成', 'One-time SQL 執行失敗或權限不足');
    }

    // ======================================================================
    // 資料檢視 UserDB
    // ======================================================================
    $scope.ReviewUserDB = () => {
        if ($scope.busy.userdb) return;
        $scope.busy.userdb = true;
        appService.ReviewUserDB({})
            .then((ret) => {
                if (Array.isArray(ret.data)) {
                    $scope.userDB = ret.data;
                    $scope.viewer = 'user';
                    showResult('檢視 UserDB', true, '已載入 ' + ret.data.length + ' 筆員工資料');
                } else {
                    const r = parseResult(ret.data, '', '無法取得資料');
                    showResult('檢視 UserDB', false, r.message);
                }
            })
            .catch((ret) => showResult('檢視 UserDB', false, httpError(ret)))
            .finally(() => { $scope.busy.userdb = false; });
    }

    // ======================================================================
    // 其他舊功能（畫面上目前沒有按鈕，保留供需要時使用）
    // ======================================================================
    $scope.InsertProjectItem = () => {
        run('projectItem', '匯入計畫項目', () => appService.InsertProjectItem({}), '已匯入計畫項目', '沒有資料或權限不足');
    }

    $scope.UpdateUser = () => {
        run('updateUser', '更新員工名單', () => appService.UpdateUser({}), '已更新員工名單', '沒有資料或權限不足');
    }

    $scope.CreateMonthlyRecord = (yymm) => {
        run('monthly', '建立本月工作紀錄表', () => appService.CreateMonthlyRecord({ yymm: yymm }), '已建立', '沒有資料或權限不足');
    }

    $scope.InsertKpiModels = () => {
        run('kpiModels', '建立 KPI 模型', () => appService.InsertKpiModels({}), '已建立 KPI 模型', '建立失敗或權限不足');
    }

    $scope.DeleteKpiModels = (year) => {
        run('delKpiModels', '刪除 ' + year + ' 年度 KPI', () => appService.DeleteKpiModels({ year: year }), '已刪除', '刪除失敗或權限不足');
    }

    $scope.DeleteSolitaryKpiModels = () => {
        run('delSolitary', '刪除孤立 KPI', () => appService.DeleteSolitaryKpiModels({}), '已刪除', '刪除失敗或權限不足');
    }

    // 更新通知 <-- 培文
    $scope.UpdateNotify = () => {
        run('notify', '更新通知', () => appService.UpdateNotify({}), '通知已更新', '更新通知失敗或權限不足');
    }

    // ======================================================================
    // 資料庫重置（只有系統管理員看得到；長按確認後呼叫）
    // ======================================================================
    const resetApis = {
        '自評表': () => appService.DeleteAssessemnt({}),
        '核心專業': () => appService.DeleteProfession({}),
        '行事曆': () => appService.DeleteGSchedule({}),
        '升等規劃': () => appService.DeletePromotion({}),
        '工作紀錄': () => appService.DeleteTasklog({}),
        '我要抱抱': () => appService.DeleteForum({}),
        'KPI': () => appService.DeleteKpi({}),
        '群組規劃': () => appService.DeleteGroupPlan({}),
        '個人規劃': () => appService.DeletePersonalPlan({}),
        '人才資料庫': () => appService.DeleteTalent({}),
        '拓展專業培養': () => appService.DeleteGEducation({}),
        '票選活動': () => appService.DeleteBallot({})
    };

    $scope.ResetDB = (dbname) => {
        const api = resetApis[dbname];
        if (!api) { showResult('重置 ' + dbname, false, '沒有這個資料庫'); return; }
        run('reset', '重置【' + dbname + '】', api, '已重置【' + dbname + '】', '重置失敗或權限不足');
    }

    // $scope.OneTimeSQL2 = () => {

    //     appService.OneTimeSQL2({})
    //         .then((ret) => {
    //             if (ret.data)
    //                 console.log("succeed");
    //             else
    //                 console.log("inner error");
    //         })
    //         .catch((ret) => {
    //             alert('Error');
    //         });
    // }


    // $scope.OneTimeSQL3 = () => {

    //     appService.OneTimeSQL3({})
    //         .then((ret) => {
    //             if (ret.data)
    //                 console.log("succeed");
    //             else
    //                 console.log("inner error");
    //         })
    //         .catch((ret) => {
    //             alert('Error');
    //         });
    // }


}]);
