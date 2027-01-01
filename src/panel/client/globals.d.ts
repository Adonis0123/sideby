// WHY: ambient declarations for LOGIC and MENU_LIB symbols prepended to main.ts inside PAGE_SCRIPT.
declare const CHECK: string
declare function esc(s: string): string
declare function cn(...parts: any[]): string
declare function menuItem(entry: Record<string, any>, menuId?: string): string

declare function quotaIsStale(a0: any, a1: any, a2?: any): any
declare function windowAge(a0: any, a1: any, a2: any, a3?: any, a4?: any): any
declare function quotaAge(a0: any, a1: any, a2?: any, a3?: any): any
declare function limitResetOffer(a0: any, a1: any, a2: any, a3: any): any
declare function portalRefresh(a0: any, a1: any): any
declare function openBridge(a0: any, a1: any, a2: any): any
declare function openBridged(a0: any, a1: any): any
declare function catalogNorm(a0: any): any
declare function catalogMatchLevel(a0: any, a1: any): any
declare function searchCatalog(a0: any, a1: any): any
declare function filterCommands(a0: any, a1: any, a2: any): any
declare function aiTaskAccounts(a0: any): any
declare function askBridge(a0: any, a1: any, a2: any): any
declare function askBridged(a0: any, a1: any): any
declare function askCopy(a0: any, a1: any, a2: any): any
declare function askPermissionNote(a0: any, a1: any): any
declare function quotaAskable(a0: any): any
declare function stripSecrets(a0: any): any
declare function taskFindings(a0: any): any
declare function aliasArgsOf(a0: any, a1: any): any
declare function aliasIssue(a0: any, a1: any, a2: any, a3: any, a4: any): any
declare function aliasPrefix(a0: any, a1: any): any
declare function orderedAliases(a0: any): any
declare function accountTitle(a0: any): any
declare function vendorAlias(a0: any, a1: any, a2: any): any
declare function attentionReasons(a0: any, a1: any, a2: any, a3: any, a4?: any): any
declare function expiredLogins(a0: any): any
declare function attentionWhy(a0: any, a1: any, a2: any, a3: any, a4?: any): any
declare function quotaHighLevel(a0: any, a1: any, a2: any, a3?: any): any
declare function autostartNote(a0: any, a1: any): any
declare function hotkeyFromKey(a0: any): any
declare function hotkeyPressKind(a0: any): any
declare function cacheHitRate(a0: any): any
declare function categoryOrder(a0: any, a1: any): any
declare function fileSize(a0: any): any
declare function fixPrompt(a0: any, a1: any): any
declare function foldSkips(a0: any): any
declare function formatDuration(a0: any, a1: any): any
declare function formatLaunchArgs(a0: any): any
declare function parseLaunchArgs(a0: any): any
declare function resetWhen(a0: any, a1: any, a2: any, a3?: any): any
declare function foldToolCalls(a0: any): any
declare function highlightParts(a0: any, a1: any): any
declare function historyEmpty(a0: any): any
declare function skillUntried(a0: any, a1: any, a2: any): boolean
declare function skillView(a0: any, a1: any): any
declare function historyRowSig(a0: any, a1: any, a2: any, a3: any): any
declare function historyWhen(a0: any, a1: any): any
declare function historyWhenNext(a0: any, a1: any): any
declare function handoffChangeOf(a0: any, a1: any): any
declare function handoffHintAccount(a0: any, a1: any, a2: any, a3: any): any
declare function handoffRows(a0: any, a1: any, a2: any, a3: any): any
declare function handoffTaskFacts(a0: any, a1: any, a2: any, a3: any, a4?: any): any
declare function networkDiagnoseTaskFacts(a0: any): any
declare function networkTaskFacts(a0: any): any
declare function inDisplayOrder(a0: any, a1: any, a2: any): any
declare function loginClusters(a0: any): any
declare function loginKey(a0: any): any
declare function maskEmail(a0: any): any
declare function matchesQuery(a0: any, a1: any, a2: any): any
declare function menuPlacement(a0: any, a1: any, a2: any, a3: any, a4?: any, a5?: any, a6?: any): any
declare function radioStep(a0: any, a1: any, a2: any): any
declare function reloadForBuild(a0: any): any
declare function dotsKeepKeyboard(a0: any): any
declare function mergeDaily(a0: any): any
declare function mergeUsage(a0: any): any
declare function messageChip(a0: any, a1?: any): any
declare function messageNews(a0: any, a1: any): any
declare function messageToCheck(a0: any): any
declare function longWindow(a0: any): any
declare function newAccountDir(a0: any, a1: any, a2: any, a3?: any): any
declare function nextReset(a0: any, a1: any): any
declare function pickNowChoice(a0: any, a1: any, a2: any): any
declare function canLeaveLocal(a0: any, a1: any): any
declare function codeSwapOutcome(a0: any): any
declare function dateFormatter(): any
declare function runCodeSwap(a0: any): any
declare function switchFailure(a0: any): any
declare function findingSentence(a0: any, a1: any, a2: any, a3?: any): any
declare function panelFixes(a0: any, a1: any): any
declare function panelHint(a0: any, a1: any, a2: any): any
declare function panelLang(a0: any, a1: any, a2: any): any
declare function panelMigration(a0: any, a1: any): any
declare function panelPrefs(a0: any, a1: any, a2: any): any
declare function passedWindow(a0: any, a1: any, a2: any): any
declare function quotaPressure(a0: any, a1: any): any
declare function remoteControlSummary(a0: any, a1: any): any
declare function remoteControlTodo(a0: any, a1: any): any
declare function advisorSummary(a0: any): any
declare function advisorPick(a0: any, a1: any, a2: any): any
declare function advisorPending(a0: any, a1: any, a2: any): any
declare function groupsToAccept(a0: any): any
declare function saveHandoffChange(a0: any, a1: any, a2?: any): any
declare function enableOutcome(a0: any): any
declare function reorder(a0: any, a1: any, a2: any, a3: any): any
declare function sortMenu(a0: any, a1: any, a2: any, a3: any): any
declare function rowBadge(a0: any, a1: any): any
declare function sendBlock(a0: any): any
declare function sendFileProblem(a0: any, a1: any): any
declare function sendResultView(a0: any, a1: any): any
declare function sessionAge(a0: any, a1: any): any
declare function sessionLabelParts(a0: any): any
declare function sessionRowShape(a0: any, a1?: any): any
declare function sessionSaid(a0: any): any
declare function shortCwd(a0: any, a1?: any): any
declare function shortSessionLabel(a0: any): any
declare function sortAccounts(a0: any, a1: any, a2: any, a3?: any): any
declare function startedFromView(a0: any): any
declare function sortSessions(a0: any): any
declare function projectGroups(a0: any, a1?: any): any
declare function groupRowId(a0: any): any
declare function groupWords(a0: any, a1: any): any
declare function turnKey(a0: any): string
declare function nextUp(a0: any, a1?: any): any
declare function histFilters(a0: any): any
declare function mdBlocks(a0: any): any
declare function applySideProgress(a0: any, a1: any, a2: any): any
declare function sidePhase(a0: any, a1: any): any
declare function sideCut(a0: any, a1: any): any
declare function selectOffer(a0: any): any
declare function sideQuote(a0: any): any
declare function sideNext(a0: any, a1?: any, a2?: any): any
declare function sideShrink(a0: any): Promise<any>
declare function sideUpload(a0: any, a1: any, a2: any, a3: any, a4: any): Promise<any>
declare function sideRead(a0: any, a1: any, a2: any): any
declare const Highlight: any
declare function keptText(a0: any, a1: any): any
declare function keptEdited(a0: any, a1: any, a2: any): any
declare function keptPick(a0: any, a1: any, a2: any): any
declare function keptNewer(a0: any, a1: any): any
declare function sideFailed(a0: any, a1: any): any
declare function sideBackIn(a0: any, a1: any): any
declare function sideTabs(a0: any, a1: any): any
declare function sideMerge(a0: any, a1: any, a2: any, a3: any): any
declare function sideCompany(a0: any): any
declare function sideAnswerer(a0: any, a1: any): any
declare function sideSame(a0: any, a1: any): any
declare function sideJoin(a0: any, a1: any, a2: any, a3: any): any
declare function sideEffort(a0: any, a1: any): any
declare function sideNumbers(a0: any): any
declare function sideMark(a0: any, a1: any): any
declare function mdInline(a0: any): any
declare function suggestAlias(a0: any, a1: any, a2: any): any
declare function suggestName(a0: any): any
declare function tailInView(a0: any, a1: any, a2: any, a3?: any): any
declare function toastMerge(a0: any, a1: any, a2?: any): any
declare function updatedAge(a0: any): any
declare function pinnedIn(a0: any, a1: any): any
declare function hiddenIn(a0: any, a1: any): any
declare function disabledIn(a0: any, a1?: any): any
declare function skillSight(a0: any): any
declare function widthFollower(a0: any, a1: any, a2: any, a3: any, a4: any): any
declare function widthTier(a0: any): any
declare function windowState(a0: any, a1: any, a2: any, a3: any, a4?: any): any
declare function columnWindows(a0: any, a1: any): any
declare function withPinned(a0: any, a1?: any): any
declare function uaWhen(a0: any, a1: any): any
declare function uaStatusParts(a0: any): any
declare function uaEffectiveParts(a0: any): any
declare function uaOnChoices(a0: any, a1: any): any
declare function uaPickTime(a0: any, a1: any): any
declare function uaSlotNight(a0: any): any
declare function uaDayRuns(a0: any): any
declare function uaToggleDay(a0: any, a1: any): any
declare function uaSameSlot(a0: any, a1: any): any
declare function uaGroupPending(a0: any): any
declare function uaGroupByProject(a0: any): any
declare function uaCards(a0: any, a1?: any, a2?: any): any
declare function uaParseClock(a0: any): any
declare function uaStepClock(a0: any, a1: any, a2: any): any
declare function uaShouldRead(a0: any): any
declare function uaWaitingCount(a0: any, a1: any): any

interface HTMLElement {
  _drawn?: string | boolean
  _leaving?: any
  _fold?: any
}
interface Element {
  _fold?: any
}
interface Error {
  code?: string
  status?: number
  operationId?: string
  retryable?: boolean
  network?: boolean
}
