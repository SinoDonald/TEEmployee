/**
 * 30 會議列管追蹤 (Meeting)
 *
 * 只跑這支：.\scripts\Run-Tests.ps1 -Only 30-meeting -Restart
 *
 * 每個測試用 API 自己建立一個新會議 (名稱以「自動化測試」開頭)，互不影響；
 * 只寫入測試站台的 Meeting.db，下次測試開始前會自動還原。
 *
 * 角色 (從 roles.json 挑 4 位不同的員工)：
 *   owner     建立會議 → 自動成為管理者
 *   assignee  一般成員，被指派為議題負責人
 *   member    一般成員，不是負責人
 *   outsider  不是這個會議的成員
 */
import { test, expect, APIRequestContext } from '@playwright/test';
import { getRole, loadRoles, TestUser, RoleKey } from './helpers/env';
import { apiAs, loginPage } from './helpers/auth';
import { post, wasDenied, firstLines, ApiResult } from './helpers/api';
import { settle } from './helpers/monitor';

// ----------------------------------------------------------------------------- 準備

interface People { owner: TestUser; assignee: TestUser; member: TestUser; outsider: TestUser }

/** 挑 4 位不同的員工；優先用固定角色，讓每次測試的人相同 */
function pickPeople(): People | null {
  const prefer: RoleKey[] = ['groupManager', 'employee', 'employee2', 'pm', 'subManager', 'deptManager'];
  const picked: TestUser[] = [];
  const add = (u?: TestUser) => { if (u && u.empno && !picked.some((p) => p.empno === u.empno)) picked.push(u); };
  prefer.forEach((k) => add(getRole(k)));
  loadRoles().users.forEach((u) => { if (picked.length < 4) add(u); });
  if (picked.length < 4) return null;
  const [owner, assignee, member, outsider] = picked;
  return { owner, assignee, member, outsider };
}

function today(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 呼叫成功：有實際結果 (true 或 id > 0) */
function ok(r: ApiResult): boolean {
  return !r.isServerErrorPage && r.status === 200 && !wasDenied(r);
}

interface Fixture {
  p: People;
  api: Record<keyof People, APIRequestContext>;
  meetingId: number;
  categoryId: number;
  issueId: number;
  issueName: string;
  call: (who: keyof People, url: string, data?: any) => Promise<ApiResult>;
  getMeeting: (who?: keyof People) => Promise<any>;
  dispose: () => Promise<void>;
}

/**
 * 建立一個會議：owner 為管理者，assignee、member 為成員，
 * 一個分類、一個指派給 assignee 的議題 (昨天到期 → 逾期)。
 */
async function setup(): Promise<Fixture> {
  const p = pickPeople();
  test.skip(!p, 'User.db 中找不到 4 位不同的員工');
  const people = p as People;

  const api = {
    owner: await apiAs(people.owner.empno),
    assignee: await apiAs(people.assignee.empno),
    member: await apiAs(people.member.empno),
    outsider: await apiAs(people.outsider.empno),
  };
  const call = (who: keyof People, url: string, data: any = {}) => post(api[who], url, data);

  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const created = await call('owner', 'Meeting/CreateMeeting', { name: `自動化測試會議 ${stamp}` });
  expect(ok(created), `建立會議失敗：${firstLines(created.text)}`).toBe(true);
  const meetingId = Number(created.json);

  for (const who of ['assignee', 'member'] as const) {
    const r = await call('owner', 'Meeting/AddMember', { meetingId, empno: people[who].empno, isManager: false });
    expect(ok(r), `加入成員 ${people[who].empno} 失敗：${r.text.slice(0, 150)}`).toBe(true);
  }

  const cat = await call('owner', 'Meeting/AddCategory', { meetingId, name: '設計' });
  expect(ok(cat), `新增分類失敗：${cat.text.slice(0, 150)}`).toBe(true);
  const categoryId = Number(cat.json);

  const issueName = `自動化測試議題 ${stamp}`;
  const issue = await call('owner', 'Meeting/AddIssue', {
    issue: {
      meeting_id: meetingId, name: issueName, content: '測試內容', category_id: categoryId,
      status: 0, due_date: today(-1), assignees: [{ empno: people.assignee.empno }],
    },
  });
  expect(ok(issue), `新增議題失敗：${issue.text.slice(0, 150)}`).toBe(true);
  const issueId = Number(issue.json);

  // 後端 Json(null) 回傳空白內容 (不是 "null" 字串)，解析後是 undefined → 一律視為 null
  const getMeeting = async (who: keyof People = 'owner') => (await call(who, 'Meeting/GetMeeting', { id: meetingId })).json ?? null;
  const dispose = async () => { for (const a of Object.values(api)) await a.dispose(); };

  return { p: people, api, meetingId, categoryId, issueId, issueName, call, getMeeting, dispose };
}

/** 在議題上新增一筆進度，回傳新 id */
async function addProgress(f: Fixture, who: keyof People, content: string): Promise<ApiResult> {
  return f.call(who, 'Meeting/AddProgress', { progress: { issue_id: f.issueId, content } });
}

// ----------------------------------------------------------------------------- 會議與成員

test.describe('會議列管追蹤 Meeting｜會議與成員', () => {
  test('建立者自動成為管理者；成員在列表中看得到會議', async () => {
    const f = await setup();
    const own = ((await f.call('owner', 'Meeting/GetMeetingSummaries')).json as any[]).find((m) => m.id === f.meetingId);
    expect(own, '建立者的會議列表中沒有剛建立的會議').toBeTruthy();
    expect(own.is_manager, '建立者不是管理者').toBe(true);

    const mem = ((await f.call('member', 'Meeting/GetMeetingSummaries')).json as any[]).find((m) => m.id === f.meetingId);
    expect(mem, '成員的會議列表中看不到會議').toBeTruthy();
    expect(mem.is_manager, '一般成員被標示為管理者').toBe(false);
    await f.dispose();
  });

  test('非成員：列表看不到、GetMeeting 回傳 null', async () => {
    const f = await setup();
    const list = (await f.call('outsider', 'Meeting/GetMeetingSummaries')).json as any[];
    expect(list.some((m) => m.id === f.meetingId), '非成員的列表出現這個會議').toBe(false);
    const r = await f.call('outsider', 'Meeting/GetMeeting', { id: f.meetingId });
    expect(wasDenied(r), `非成員 ${f.p.outsider.empno} 讀得到會議內容：${r.text.slice(0, 150)}`).toBe(true);
    await f.dispose();
  });

  test('一般成員與非成員都不能管理會議、成員、分類、議題', async () => {
    const f = await setup();
    const attempts: [string, any][] = [
      ['Meeting/UpdateMeeting', { id: f.meetingId, name: '被改名' }],
      ['Meeting/SetArchived', { id: f.meetingId, archived: true }],
      ['Meeting/AddMember', { meetingId: f.meetingId, empno: f.p.outsider.empno, isManager: false }],
      ['Meeting/SetManager', { meetingId: f.meetingId, empno: f.p.member.empno, isManager: true }],
      ['Meeting/RemoveMember', { meetingId: f.meetingId, empno: f.p.assignee.empno }],
      ['Meeting/AddCategory', { meetingId: f.meetingId, name: '偷加分類' }],
      ['Meeting/RenameCategory', { id: f.categoryId, name: '偷改分類' }],
      ['Meeting/AddIssue', { issue: { meeting_id: f.meetingId, name: '偷加議題', status: 0, assignees: [] } }],
      ['Meeting/UpdateIssue', { issue: { id: f.issueId, meeting_id: f.meetingId, name: '偷改議題', status: 2, assignees: [] } }],
      ['Meeting/ReorderIssues', { meetingId: f.meetingId, ids: [f.issueId] }],
      ['Meeting/DeleteCategory', { id: f.categoryId }],
      ['Meeting/DeleteIssue', { id: f.issueId }],
      ['Meeting/DeleteMeeting', { id: f.meetingId }],
    ];
    for (const who of ['member', 'assignee', 'outsider'] as const) {
      for (const [url, data] of attempts) {
        const r = await f.call(who, url, data);
        expect.soft(wasDenied(r), `${who} ${f.p[who].empno} 呼叫 ${url} 沒有被拒絕：${r.text.slice(0, 150)}`).toBe(true);
      }
    }
    // 確認資料真的沒被改
    const m = await f.getMeeting();
    expect(m.name.startsWith('自動化測試會議'), '會議被改名').toBe(true);
    expect(m.archived, '會議被封存').toBe(false);
    expect(m.issues.find((i: any) => i.id === f.issueId)?.name, '議題被修改或刪除').toBe(f.issueName);
    expect(m.members.length, '成員人數被改變').toBe(3);
    await f.dispose();
  });

  test('會議至少一位管理者：唯一的管理者不能取消自己、也不能被移除', async () => {
    const f = await setup();
    const me = f.p.owner.empno;
    expect(wasDenied(await f.call('owner', 'Meeting/SetManager', { meetingId: f.meetingId, empno: me, isManager: false })),
      '唯一的管理者可以取消自己的管理者身分').toBe(true);
    expect(wasDenied(await f.call('owner', 'Meeting/RemoveMember', { meetingId: f.meetingId, empno: me })),
      '唯一的管理者可以被移除').toBe(true);

    // 再設一位管理者後，原管理者就可以取消自己
    expect(ok(await f.call('owner', 'Meeting/SetManager', { meetingId: f.meetingId, empno: f.p.member.empno, isManager: true })),
      '無法把成員設為管理者').toBe(true);
    expect(ok(await f.call('owner', 'Meeting/SetManager', { meetingId: f.meetingId, empno: me, isManager: false })),
      '有其他管理者時仍無法取消自己').toBe(true);
    // 取消後就不再是管理者
    expect(wasDenied(await f.call('owner', 'Meeting/UpdateMeeting', { id: f.meetingId, name: '改名' })),
      '取消管理者後仍可改會議名稱').toBe(true);
    await f.dispose();
  });

  test('負責人必須是會議成員', async () => {
    const f = await setup();
    const r = await f.call('owner', 'Meeting/AddIssue', {
      issue: { meeting_id: f.meetingId, name: '指派給非成員', status: 0, assignees: [{ empno: f.p.outsider.empno }] },
    });
    expect(wasDenied(r), `可以把議題指派給非成員 ${f.p.outsider.empno}`).toBe(true);
    await f.dispose();
  });

  test('不能用竄改的 meeting_id 改到別的會議的議題', async () => {
    const f = await setup();
    // outsider 自己建一個會議 (他是那裡的管理者)，再嘗試用那個會議的 id 改 f 的議題
    const other = await f.call('outsider', 'Meeting/CreateMeeting', { name: '自動化測試-另一個會議' });
    expect(ok(other)).toBe(true);
    const r = await f.call('outsider', 'Meeting/UpdateIssue', {
      issue: { id: f.issueId, meeting_id: Number(other.json), name: '被竄改', status: 2, assignees: [] },
    });
    expect(wasDenied(r), '用自己會議的 meeting_id 改到了別人的議題').toBe(true);
    const issue = (await f.getMeeting()).issues.find((i: any) => i.id === f.issueId);
    expect(issue.name).toBe(f.issueName);
    await f.call('outsider', 'Meeting/DeleteMeeting', { id: Number(other.json) });
    await f.dispose();
  });
});

// ----------------------------------------------------------------------------- 進度

test.describe('會議列管追蹤 Meeting｜進度', () => {
  test('只有負責人可以新增進度 (管理者、一般成員、非成員都不行)', async () => {
    const f = await setup();
    expect(ok(await addProgress(f, 'assignee', '負責人填寫')), '負責人無法新增進度').toBe(true);
    for (const who of ['owner', 'member', 'outsider'] as const) {
      const r = await addProgress(f, who, `${who} 偷填`);
      expect.soft(wasDenied(r), `${who} ${f.p[who].empno} 可以新增進度`).toBe(true);
    }
    const issue = (await f.getMeeting()).issues.find((i: any) => i.id === f.issueId);
    expect(issue.progresses.length, '進度筆數不對').toBe(1);
    expect(issue.latestProgress?.empno).toBe(f.p.assignee.empno);
    await f.dispose();
  });

  test('負責人只能修改／刪除自己的進度', async () => {
    const f = await setup();
    const add = await addProgress(f, 'assignee', '原始內容');
    const pid = Number(add.json);

    for (const who of ['owner', 'member', 'outsider'] as const) {
      expect.soft(wasDenied(await f.call(who, 'Meeting/UpdateProgress', { progress: { id: pid, content: '被別人改' } })),
        `${who} 可以修改負責人的進度`).toBe(true);
      expect.soft(wasDenied(await f.call(who, 'Meeting/DeleteProgress', { id: pid })),
        `${who} 可以刪除負責人的進度`).toBe(true);
    }
    expect(ok(await f.call('assignee', 'Meeting/UpdateProgress', { progress: { id: pid, content: '本人修改' } })),
      '負責人無法修改自己的進度').toBe(true);
    let issue = (await f.getMeeting()).issues.find((i: any) => i.id === f.issueId);
    expect(issue.latestProgress?.content).toBe('本人修改');

    expect(ok(await f.call('assignee', 'Meeting/DeleteProgress', { id: pid })), '負責人無法刪除自己的進度').toBe(true);
    issue = (await f.getMeeting()).issues.find((i: any) => i.id === f.issueId);
    expect(issue.progresses.length).toBe(0);
    await f.dispose();
  });

  test('移除成員：同時取消負責人身分，之後不能再新增或修改進度', async () => {
    const f = await setup();
    const pid = Number((await addProgress(f, 'assignee', '移除前填寫')).json);

    expect(ok(await f.call('owner', 'Meeting/RemoveMember', { meetingId: f.meetingId, empno: f.p.assignee.empno })),
      '無法移除成員').toBe(true);
    const issue = (await f.getMeeting()).issues.find((i: any) => i.id === f.issueId);
    expect(issue.assignees.some((a: any) => a.empno === f.p.assignee.empno), '移除成員後仍是負責人').toBe(false);

    expect(wasDenied(await addProgress(f, 'assignee', '移除後偷填')), '被移除後仍可新增進度').toBe(true);
    expect(wasDenied(await f.call('assignee', 'Meeting/UpdateProgress', { progress: { id: pid, content: '移除後偷改' } })),
      '被移除後仍可修改舊進度').toBe(true);
    expect(await f.getMeeting('assignee'), '被移除後仍讀得到會議').toBeNull();
    await f.dispose();
  });
});

// ----------------------------------------------------------------------------- 我負責的議題

test.describe('會議列管追蹤 Meeting｜我負責的議題', () => {
  test('GetMyOpenIssues：只列未結案、未封存會議中指派給我的議題', async () => {
    const f = await setup();
    const mine = async () => ((await f.call('assignee', 'Meeting/GetMyOpenIssues')).json as any[]).find((i) => i.id === f.issueId);

    const row = await mine();
    expect(row, '負責人的「我負責的議題」沒有這個議題').toBeTruthy();
    expect(row.meeting_name.startsWith('自動化測試會議')).toBe(true);
    expect(row.category_name).toBe('設計');

    const others = ((await f.call('member', 'Meeting/GetMyOpenIssues')).json as any[]).some((i) => i.id === f.issueId);
    expect(others, '不是負責人卻出現在他的清單').toBe(false);

    // 結案後消失
    await f.call('owner', 'Meeting/UpdateIssue', {
      issue: { id: f.issueId, meeting_id: f.meetingId, name: f.issueName, category_id: f.categoryId, status: 2,
               due_date: today(-1), assignees: [{ empno: f.p.assignee.empno }] },
    });
    expect(await mine(), '結案的議題仍出現').toBeFalsy();

    // 重新開啟後出現；會議封存後消失
    await f.call('owner', 'Meeting/UpdateIssue', {
      issue: { id: f.issueId, meeting_id: f.meetingId, name: f.issueName, category_id: f.categoryId, status: 0,
               due_date: today(-1), assignees: [{ empno: f.p.assignee.empno }] },
    });
    expect(await mine(), '重新開啟的議題沒有出現').toBeTruthy();
    await f.call('owner', 'Meeting/SetArchived', { id: f.meetingId, archived: true });
    expect(await mine(), '已封存會議的議題仍出現').toBeFalsy();
    await f.dispose();
  });

  test('畫面：「我負責的議題」顯示逾期議題，按「填寫進度」可直接新增，視窗不會關閉', async ({ page }) => {
    const f = await setup();
    await loginPage(page, f.p.assignee.empno);
    await page.goto('/Meeting#mine');
    await settle(page);

    const row = page.locator('.mt-ledger-row', { hasText: f.issueName });
    await expect(row, '清單中沒有這個議題').toBeVisible();
    await expect(row.locator('.mt-due-col.mt-due-overdue'), '昨天到期的議題沒有標示逾期').toHaveCount(1);

    await row.getByRole('button', { name: '填寫進度' }).click();
    await expect(page).toHaveURL(new RegExp(`/Meeting/Issues/${f.meetingId}$`));
    const modal = page.locator('#mtProgressModal.show');
    await expect(modal, '進度視窗沒有自動開啟').toBeVisible();
    await expect(page.locator('#mtProgressText')).toBeFocused();

    await page.fill('#mtProgressText', '畫面測試：已完成');
    await page.keyboard.press('Control+Enter');
    await expect(modal.locator('.mt-tl-item').first(), '新進度沒有出現在進度紀錄').toContainText('畫面測試：已完成');
    await expect(modal, '儲存後視窗被關閉').toBeVisible();
    await expect(page.locator('#mtProgressText')).toHaveValue('');
    await f.dispose();
  });
});
