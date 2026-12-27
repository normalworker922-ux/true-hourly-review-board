"use strict";
const STORAGE_KEY = "true-hourly-review-board:v1";
const TIME_KEYS = ["main", "prep", "promo", "contact", "after"];
const TIME_LABELS = { main: "本作業", prep: "準備・調べもの", promo: "集客・発信", contact: "連絡・やりとり", after: "後処理・記録" };
const CAUSES = ["", "価格", "時間", "費用", "複合"];
const DECISIONS = ["未決定", "続ける", "直す", "やめる"];

function yen(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString("ja-JP") + "円";
}
function hoursText(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return (Number.isInteger(v) ? String(v) : String(v)) + "時間";
}
function num(v) {
  const n = Number(v);
  return isFinite(n) && n > 0 ? n : 0;
}
function isValidMonth(s) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s || "");
}
function normalizeEntry(e) {
  if (!e || !isValidMonth(e.month)) return null;
  const activity = String(e.activity || "").trim().slice(0, 40);
  if (!activity) return null;
  const times = {};
  for (const k of TIME_KEYS) times[k] = Math.round(num(e.times && e.times[k]) * 100) / 100;
  return {
    id: String(e.id || (Date.now() + "-" + Math.random().toString(36).slice(2, 8))),
    month: e.month,
    activity,
    income: Math.round(num(e.income)),
    expense: Math.round(num(e.expense)),
    times,
    target: Math.round(num(e.target)),
    cause: CAUSES.includes(e.cause) ? e.cause : "",
    causeMemo: String(e.causeMemo || "").slice(0, 160),
    next: String(e.next || "").slice(0, 160),
    decision: DECISIONS.includes(e.decision) ? e.decision : "未決定",
    decisionDate: /^\d{4}-\d{2}-\d{2}$/.test(e.decisionDate || "") ? e.decisionDate : "",
    experience: String(e.experience || "").slice(0, 160),
    sample: e.sample === true
  };
}
function normalizeState(raw) {
  const entries = Array.isArray(raw && raw.entries) ? raw.entries.map(normalizeEntry).filter(Boolean) : [];
  return { entries };
}
function totalHours(entry) {
  return TIME_KEYS.reduce((s, k) => s + num(entry.times && entry.times[k]), 0);
}
function profit(entry) { return (Number(entry.income) || 0) - (Number(entry.expense) || 0); }
function trueHourly(entry) {
  const h = totalHours(entry);
  if (h <= 0) return null;
  return profit(entry) / h;
}
function timeShares(entry) {
  const h = totalHours(entry);
  const shares = {};
  for (const k of TIME_KEYS) shares[k] = h > 0 ? num(entry.times[k]) / h : 0;
  return shares;
}
function biggestTime(entry) {
  let best = null;
  for (const k of TIME_KEYS) {
    const v = num(entry.times && entry.times[k]);
    if (v > 0 && (best === null || v > best.hours)) best = { key: k, label: TIME_LABELS[k], hours: v };
  }
  return best;
}
function targetGap(entry) {
  const target = num(entry.target);
  const h = totalHours(entry);
  const hourly = trueHourly(entry);
  if (!target || h <= 0 || hourly === null) return null;
  const neededIncome = Math.ceil(target * h + (Number(entry.expense) || 0));
  const neededProfit = target * h;
  const p = profit(entry);
  const maxHours = p > 0 ? p / target : null;
  return {
    target,
    diffPerHour: hourly - target,
    neededIncome,
    incomeShortfall: Math.max(0, neededIncome - (Number(entry.income) || 0)),
    hoursToCut: maxHours !== null ? Math.max(0, h - maxHours) : null,
    reached: hourly >= target
  };
}
function hints(entry) {
  const out = [];
  const h = totalHours(entry);
  const hourly = trueHourly(entry);
  const shares = timeShares(entry);
  const nonMain = 1 - (shares.main || 0);
  if (h > 0 && nonMain >= 0.5) {
    out.push("本作業以外の時間が全体の" + Math.round(nonMain * 100) + "%です。準備・集客・連絡のどこを区切れるか見直す材料になります。");
  }
  const biggest = biggestTime(entry);
  if (biggest && biggest.key !== "main" && h > 0 && biggest.hours / h >= 0.3) {
    out.push("いちばん大きいのは「" + biggest.label + "」（" + hoursText(biggest.hours) + "）です。ここを1つ減らす・型にするのが次の改善候補です。");
  }
  const income = Number(entry.income) || 0;
  const expense = Number(entry.expense) || 0;
  if (income > 0 && expense / income >= 0.5) {
    out.push("費用が収入の" + Math.round(expense / income * 100) + "%です。月額ツール代が売上に対して重くないか確認する材料になります（解約の判断は利用頻度と合わせて）。");
  }
  if (income === 0 && h > 0) {
    out.push("この月は収入0円です。始めたばかり・仕込みの月なら、時給だけで判断せず判断日を先に決めるのがおすすめです。");
  }
  if (hourly !== null && hourly < 0) {
    out.push("差引がマイナスです。費用が先行する月もあります。何か月で取り返す計画か、判断日までに何を変えるかをメモしておくと見直しやすくなります。");
  }
  if (h === 0) {
    out.push("作業時間が入っていません。ざっくりでよいので内訳を入れると本当の時給が出ます。");
  }
  return out;
}
function summarize(entries) {
  let income = 0, expense = 0, hours = 0;
  for (const e of entries) {
    income += Number(e.income) || 0;
    expense += Number(e.expense) || 0;
    hours += totalHours(e);
  }
  const p = income - expense;
  return { income, expense, profit: p, hours, hourly: hours > 0 ? p / hours : null, count: entries.length };
}
function sortedEntries(entries) {
  return [...entries].sort((a, b) => a.month === b.month
    ? a.activity.localeCompare(b.activity, "ja")
    : a.month.localeCompare(b.month));
}
function csvEscape(v) {
  const s = String(v == null ? "" : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildCsv(entries) {
  const head = ["対象月", "活動名", "収入(円)", "費用(円)", "差引(円)",
    "本作業(時間)", "準備(時間)", "集客(時間)", "連絡(時間)", "後処理(時間)", "総作業時間",
    "本当の時給(円)", "目標時給(円)", "主な原因", "原因メモ", "次の改善1つ", "判断", "判断日", "経験を積む期間メモ"];
  const lines = [head.join(",")];
  for (const e of sortedEntries(entries)) {
    const hourly = trueHourly(e);
    lines.push([
      e.month, e.activity, e.income, e.expense, profit(e),
      e.times.main, e.times.prep, e.times.promo, e.times.contact, e.times.after,
      Math.round(totalHours(e) * 100) / 100,
      hourly === null ? "" : Math.round(hourly),
      e.target || "", e.cause, e.causeMemo, e.next, e.decision, e.decisionDate, e.experience
    ].map(csvEscape).join(","));
  }
  return lines.join("\n") + "\n";
}
function sampleEntries() {
  return [
    { id: "sample-1", month: "2026-10", activity: "note（サンプル）", income: 0, expense: 1200,
      times: { main: 8, prep: 4, promo: 3, contact: 0.5, after: 1 }, target: 1000,
      cause: "時間", causeMemo: "サンプル：準備に時間がかかりすぎている", next: "準備を2時間以内に区切る",
      decision: "直す", decisionDate: "", experience: "まず3か月は練習期間として時給だけで判断しない", sample: true },
    { id: "sample-2", month: "2026-11", activity: "note（サンプル）", income: 1500, expense: 1200,
      times: { main: 8, prep: 2, promo: 3, contact: 0.5, after: 1 }, target: 1000,
      cause: "価格", causeMemo: "サンプル：売上がまだ小さい", next: "無料記事から有料記事への案内を強める",
      decision: "続ける", decisionDate: "", experience: "まず3か月は練習期間として時給だけで判断しない", sample: true },
    { id: "sample-3", month: "2026-12", activity: "note（サンプル）", income: 4000, expense: 1200,
      times: { main: 9, prep: 2, promo: 2, contact: 0.5, after: 0.5 }, target: 1000,
      cause: "", causeMemo: "", next: "うまくいった記事の型をもう1本試す",
      decision: "未決定", decisionDate: "", experience: "", sample: true }
  ].map(normalizeEntry).filter(Boolean);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { STORAGE_KEY, TIME_KEYS, TIME_LABELS, yen, hoursText, normalizeEntry, normalizeState,
    totalHours, profit, trueHourly, timeShares, biggestTime, targetGap, hints, summarize,
    sortedEntries, buildCsv, sampleEntries };
}

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  let state = load();
  let editingId = "";

  function load() {
    try { return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")); }
    catch (e) { return { entries: [] }; }
  }
  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function status(msg) { $("statusText").textContent = msg; }
  function decisionBadge(d) {
    const cls = d === "続ける" ? "keep" : d === "直す" ? "fix" : d === "やめる" ? "stop" : "";
    return '<span class="badge ' + cls + '">' + esc(d) + "</span>";
  }
  function stackHtml(entry) {
    const shares = timeShares(entry);
    const colors = { main: "var(--c-main)", prep: "var(--c-prep)", promo: "var(--c-promo)", contact: "var(--c-contact)", after: "var(--c-after)" };
    const parts = TIME_KEYS.filter((k) => shares[k] > 0)
      .map((k) => '<span style="width:' + (shares[k] * 100).toFixed(1) + "%;background:" + colors[k] + '"></span>').join("");
    const legend = TIME_KEYS.filter((k) => num(entry.times[k]) > 0)
      .map((k) => "<li><i style=\"background:" + colors[k] + '"></i>' + TIME_LABELS[k] + " " +
        hoursText(entry.times[k]) + "（" + Math.round(shares[k] * 100) + "%）</li>").join("");
    if (!parts) return "";
    return '<div class="stack" aria-hidden="true">' + parts + '</div><ul class="legend">' + legend + "</ul>";
  }
  function entryDetailHtml(e) {
    const hourly = trueHourly(e);
    const gap = targetGap(e);
    const hs = hints(e);
    let html = "";
    html += '<p class="formula">（収入 ' + yen(e.income) + " − 費用 " + yen(e.expense) + "）÷ 総作業時間 " +
      hoursText(totalHours(e)) + " ＝ 差引 " + yen(profit(e)) + "</p>";
    html += stackHtml(e);
    if (gap) {
      html += '<p class="small">目標時給 ' + yen(gap.target) + " に対して " +
        (gap.reached ? yen(gap.diffPerHour) + " 上回っています。"
          : yen(Math.abs(gap.diffPerHour)) + " 足りません。同じ時間なら収入があと約" + yen(gap.incomeShortfall) +
            "必要" + (gap.hoursToCut !== null ? "、同じ差引なら時間を約" + hoursText(gap.hoursToCut) + "削ると届く計算です。" : "です。")) + "</p>";
    }
    if (e.cause || e.causeMemo) html += '<p class="small">時給を下げている原因：' + esc(e.cause || "—") + (e.causeMemo ? "／" + esc(e.causeMemo) : "") + "</p>";
    if (e.next) html += '<p class="small">次の改善1つ：' + esc(e.next) + "</p>";
    if (e.experience) html += '<p class="small">経験を積む期間：' + esc(e.experience) + "</p>";
    if (e.decisionDate) html += '<p class="small">判断日：' + esc(e.decisionDate) + "</p>";
    if (hs.length) html += '<div class="hints"><strong>見直しの材料</strong><ul>' + hs.map((h) => "<li>" + esc(h) + "</li>").join("") + "</ul></div>";
    return html;
  }

  function render() {
    const entries = sortedEntries(state.entries);
    const sum = summarize(entries);
    $("sumProfit").textContent = yen(sum.profit);
    $("sumHours").textContent = hoursText(sum.hours);
    $("sumHourly").textContent = sum.hourly === null ? "—" : yen(sum.hourly);

    const latest = entries.length ? entries[entries.length - 1] : null;
    if (!latest) {
      $("latestBox").innerHTML = '<p class="small">まだ記録がありません。下のフォームから1か月分を入れるか、「サンプルを入れて試す」を押してください。</p>';
    } else {
      const hourly = trueHourly(latest);
      $("latestBox").innerHTML =
        '<div class="month-label">' + esc(latest.month) + "・" + esc(latest.activity) + " " + decisionBadge(latest.decision) + "</div>" +
        '<div class="big-hourly' + (hourly !== null && hourly < 0 ? " negative" : "") + '">' +
        (hourly === null ? "—" : yen(hourly)) + ' <span class="unit">/ 時間</span></div>' +
        entryDetailHtml(latest);
    }

    const filter = $("filterActivity");
    const current = filter.value || "all";
    const activities = [...new Set(entries.map((e) => e.activity))];
    filter.innerHTML = '<option value="all">すべて</option>' +
      activities.map((a) => '<option value="' + esc(a) + '">' + esc(a) + "</option>").join("");
    filter.value = activities.includes(current) ? current : "all";
    const shown = filter.value === "all" ? entries : entries.filter((e) => e.activity === filter.value);

    const maxAbs = Math.max(1, ...shown.map((e) => Math.abs(trueHourly(e) || 0)));
    $("trendBox").innerHTML = shown.map((e) => {
      const hourly = trueHourly(e);
      const pct = hourly === null ? 0 : Math.min(100, Math.abs(hourly) / maxAbs * 100);
      return '<div class="trend-row"><span>' + esc(e.month) + '</span><div class="trend-bar"><span class="' +
        (hourly !== null && hourly < 0 ? "negative" : "") + '" style="width:' + pct.toFixed(1) + '%"></span></div><span>' +
        (hourly === null ? "—" : yen(hourly)) + "</span></div>";
    }).join("");

    $("trendTable").querySelector("tbody").innerHTML = shown.map((e) => {
      const hourly = trueHourly(e);
      return "<tr><td>" + esc(e.month) + "</td><td>" + esc(e.activity) + "</td><td>" + yen(profit(e)) +
        "</td><td>" + hoursText(totalHours(e)) + "</td><td>" + (hourly === null ? "—" : yen(hourly)) +
        "</td><td>" + esc(e.decision) + "</td></tr>";
    }).join("");

    $("emptyText").hidden = entries.length > 0;
    $("entryList").innerHTML = [...entries].reverse().map((e) => {
      const hourly = trueHourly(e);
      return "<li><div class=\"entry-head\"><strong>" + esc(e.month) + "・" + esc(e.activity) + "</strong>" +
        "<span>" + decisionBadge(e.decision) + ' <span class="entry-actions">' +
        '<button type="button" data-edit="' + esc(e.id) + '">編集</button>' +
        '<button type="button" data-del="' + esc(e.id) + '">削除</button></span></span></div>' +
        '<p class="formula">本当の時給 <strong>' + (hourly === null ? "—" : yen(hourly)) + "</strong></p>" +
        entryDetailHtml(e) + "</li>";
    }).join("");
  }

  function formEntry() {
    return normalizeEntry({
      id: editingId || undefined,
      month: $("fMonth").value,
      activity: $("fActivity").value,
      income: $("fIncome").value,
      expense: $("fExpense").value,
      times: { main: $("fMain").value, prep: $("fPrep").value, promo: $("fPromo").value,
        contact: $("fContact").value, after: $("fAfter").value },
      target: $("fTarget").value,
      cause: $("fCause").value,
      causeMemo: $("fCauseMemo").value,
      next: $("fNext").value,
      decision: $("fDecision").value,
      decisionDate: $("fDecisionDate").value,
      experience: $("fExperience").value
    });
  }
  function updatePreview() {
    const e = formEntry();
    if (!e) { $("formPreview").textContent = ""; return; }
    const hourly = trueHourly(e);
    $("formPreview").textContent = "入力中の計算：差引 " + yen(profit(e)) + " ÷ 総作業時間 " +
      hoursText(totalHours(e)) + " ＝ 本当の時給 " + (hourly === null ? "—（時間を入れると出ます）" : yen(hourly));
  }
  function resetForm() {
    editingId = "";
    $("entryForm").reset();
    $("fId").value = "";
    $("saveBtn").textContent = "この月を記録する";
    $("cancelEditBtn").hidden = true;
    const now = new Date();
    $("fMonth").value = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    updatePreview();
  }

  $("entryForm").addEventListener("input", updatePreview);
  $("entryForm").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const entry = formEntry();
    if (!entry) { status("対象月と活動名を入れてください。"); return; }
    if (editingId) {
      const i = state.entries.findIndex((e) => e.id === editingId);
      if (i >= 0) state.entries[i] = entry;
      status(entry.month + "・" + entry.activity + " を更新しました。");
    } else {
      state.entries.push(entry);
      status(entry.month + "・" + entry.activity + " を記録しました。本当の時給は " +
        (trueHourly(entry) === null ? "—" : yen(trueHourly(entry))) + " です。");
    }
    save(); resetForm(); render();
  });
  $("cancelEditBtn").addEventListener("click", resetForm);
  $("filterActivity").addEventListener("change", render);
  $("entryList").addEventListener("click", (ev) => {
    const editId = ev.target.getAttribute && ev.target.getAttribute("data-edit");
    const delId = ev.target.getAttribute && ev.target.getAttribute("data-del");
    if (editId) {
      const e = state.entries.find((x) => x.id === editId);
      if (!e) return;
      editingId = e.id;
      $("fMonth").value = e.month; $("fActivity").value = e.activity;
      $("fIncome").value = e.income; $("fExpense").value = e.expense;
      $("fMain").value = e.times.main || ""; $("fPrep").value = e.times.prep || "";
      $("fPromo").value = e.times.promo || ""; $("fContact").value = e.times.contact || "";
      $("fAfter").value = e.times.after || "";
      $("fTarget").value = e.target || ""; $("fCause").value = e.cause;
      $("fCauseMemo").value = e.causeMemo; $("fNext").value = e.next;
      $("fDecision").value = e.decision; $("fDecisionDate").value = e.decisionDate;
      $("fExperience").value = e.experience;
      $("saveBtn").textContent = "更新する";
      $("cancelEditBtn").hidden = false;
      updatePreview();
      $("form-h").scrollIntoView({ behavior: "smooth" });
    }
    if (delId) {
      const e = state.entries.find((x) => x.id === delId);
      if (e && confirm(e.month + "・" + e.activity + " の記録を削除しますか？")) {
        state.entries = state.entries.filter((x) => x.id !== delId);
        save(); render(); status("削除しました。");
      }
    }
  });

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $("csvBtn").addEventListener("click", () => {
    if (!state.entries.length) { status("書き出す記録がありません。"); return; }
    download("true-hourly-review.csv", "\uFEFF" + buildCsv(state.entries), "text/csv;charset=utf-8");
    status("CSVを書き出しました。");
  });
  $("jsonBtn").addEventListener("click", () => {
    download("true-hourly-review-backup.json", JSON.stringify(state, null, 2), "application/json");
    status("JSONバックアップを書き出しました。");
  });
  $("jsonFile").addEventListener("change", (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    file.text().then((text) => {
      const imported = normalizeState(JSON.parse(text));
      if (!imported.entries.length) { status("読み込める記録がありませんでした。"); return; }
      if (!confirm(imported.entries.length + "件を読み込み、いまの記録と置き換えますか？")) return;
      state = imported; save(); resetForm(); render();
      status(imported.entries.length + "件を読み込みました。");
    }).catch(() => status("JSONを読み込めませんでした。ファイルを確認してください。"));
    ev.target.value = "";
  });
  $("sampleBtn").addEventListener("click", () => {
    const samples = sampleEntries().filter((s) => !state.entries.some((e) => e.id === s.id));
    if (!samples.length) { status("サンプルはすでに入っています。"); return; }
    state.entries.push(...samples);
    save(); render();
    status("サンプル3か月分を入れました。活動名に「サンプル」と付いています。編集・削除できます。");
  });
  $("clearBtn").addEventListener("click", () => {
    if (!state.entries.length) { status("消す記録がありません。"); return; }
    if (!confirm("全ての記録を消しますか？ 先にJSON書き出しでバックアップするのがおすすめです。")) return;
    state = { entries: [] }; save(); resetForm(); render(); status("全データを消しました。");
  });

  resetForm();
  render();
}
