// ============================================================
// core/auto-pair.js
// 여러 파일을 한꺼번에 올렸을 때 PMS ↔ 외부시스템(이지바로/RCMS) 짝을 "추천"한다.
//
// 파일 안에는 과제 구분값이 없어서 100% 확신할 방법은 없다. 그래서
//  - 확실한 짝만 자동으로 채우고 (사람이 확인 후 ✕로 뺄 수 있음)
//  - 애매한 파일은 그대로 남겨 사용자가 직접 짝짓게 한다.
// 잘못 짝지으면 에러 없이 조용히 틀린 결과가 나오므로, 애매하면 "안 묶는" 쪽을 택한다.
//
// 판단 근거
//  1) 예산 구성 유사도: 비목별 배정예산(이월+실행)이 얼마나 겹치는지 (0~1).
//     같은 과제는 PMS·외부시스템에 거의 같은 예산이 등록돼 있다.
//     집행실적은 시점 차이로 원래 다를 수 있어 쓰지 않는다.
//  2) 파일명 과제코드(예: 26AB1001): 둘 다 있으면 같을 때 가산, 다를 때 제외.
//     파일명은 사람마다 다르게 저장할 수 있어 보조 근거로만 쓴다.
// ============================================================

window.AutoPair = (() => {
  const Registry = window.SystemRegistry;

  const MIN_SIMILARITY = 0.9;   // 코드 근거 없이 예산만으로 묶을 최소 유사도
  const MIN_WITH_CODE = 0.5;    // 과제코드가 같을 때 묶을 최소 유사도 (예산이 일부 달라도 허용)
  const AMBIGUITY_GAP = 0.03;   // 1등과 2등 후보 점수 차가 이보다 작으면 애매 → 자동으로 안 묶음

  // 파일 하나의 비목별 배정예산(이월+실행) 프로필
  function budgetProfile(type, grid) {
    const adapter = Registry.get(type);
    if (!adapter || !grid) return null;
    const loc = adapter.locate(grid);
    if (!loc.ok) return null;
    const { sums } = adapter.aggregate(grid, loc);
    const profile = {};
    for (const [cat, t] of Object.entries(sums)) profile[cat] = (t.carry || 0) + (t.exec || 0);
    return profile;
  }

  // 가중 자카드(Ruzicka) 유사도: Σmin / Σmax. 완전히 같으면 1, 겹치는 게 없으면 0.
  function similarity(a, b) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    let minSum = 0, maxSum = 0;
    for (const k of keys) {
      const x = Math.max(0, a[k] || 0), y = Math.max(0, b[k] || 0);
      minSum += Math.min(x, y);
      maxSum += Math.max(x, y);
    }
    return maxSum > 0 ? minSum / maxSum : 0;
  }

  // 파일명에서 과제코드 추출 (예: "..._26AB1001_홍길동.xlsx" → "26AB1001")
  function projectCode(name) {
    const m = String(name || "").toUpperCase().match(/(?:^|[^0-9A-Z])(\d{2}[A-Z]{2}\d{4})(?![0-9A-Z])/);
    return m ? m[1] : null;
  }

  // files: [{ id, name, type, grid }] (PMS와 외부시스템 섞여 있음)
  // excludeIds: 이미 짝이 있는 파일 id (건드리지 않음)
  // 반환: [{ pmsId, ezId, score, code }]
  function suggest(files, excludeIds = new Set()) {
    const isExternal = (t) => { const a = Registry.get(t); return !!a && a.isExternal === true; };
    const withProfile = (f) => ({ ...f, profile: budgetProfile(f.type, f.grid), code: projectCode(f.name) });
    const pmsList = files.filter((f) => f.type === "PMS" && !excludeIds.has(f.id)).map(withProfile).filter((f) => f.profile);
    const extList = files.filter((f) => isExternal(f.type) && !excludeIds.has(f.id)).map(withProfile).filter((f) => f.profile);

    // 모든 조합의 점수
    const candidates = [];
    for (const p of pmsList) {
      for (const e of extList) {
        const sim = similarity(p.profile, e.profile);
        const bothCoded = p.code && e.code;
        if (bothCoded && p.code !== e.code) continue;           // 과제코드가 다르면 후보에서 제외
        const codeMatch = bothCoded && p.code === e.code;
        if (sim < (codeMatch ? MIN_WITH_CODE : MIN_SIMILARITY)) continue;
        candidates.push({ pmsId: p.id, ezId: e.id, sim, codeMatch, score: sim + (codeMatch ? 1 : 0), code: codeMatch ? p.code : null });
      }
    }
    candidates.sort((a, b) => b.score - a.score);

    // 점수 높은 순으로 확정. 같은 파일을 두고 비슷한 점수의 경쟁 후보가 있으면 둘 다 보류.
    const usedPms = new Set(), usedEz = new Set(), blocked = new Set();
    const result = [];
    for (const c of candidates) {
      if (usedPms.has(c.pmsId) || usedEz.has(c.ezId)) continue;
      if (blocked.has("p" + c.pmsId) || blocked.has("e" + c.ezId)) continue;
      const rivals = candidates.filter((o) => o !== c
        && (o.pmsId === c.pmsId || o.ezId === c.ezId)
        && !usedPms.has(o.pmsId) && !usedEz.has(o.ezId)
        && c.score - o.score < AMBIGUITY_GAP);
      if (rivals.length) {
        blocked.add("p" + c.pmsId); blocked.add("e" + c.ezId);
        rivals.forEach((o) => { blocked.add("p" + o.pmsId); blocked.add("e" + o.ezId); });
        continue;
      }
      usedPms.add(c.pmsId); usedEz.add(c.ezId);
      result.push({ pmsId: c.pmsId, ezId: c.ezId, score: c.sim, code: c.code });
    }
    return result;
  }

  return { suggest, similarity, projectCode, budgetProfile };
})();

if (typeof module !== "undefined") module.exports = window.AutoPair;
