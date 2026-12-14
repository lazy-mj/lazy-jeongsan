// 자동 짝짓기(core/auto-pair.js) 테스트 (Node 환경, 실제 앱에는 포함되지 않음)
// 실행: node tests/auto-pair-test.js
global.window = global;
const fs = require('fs');
for (const f of [
  './js/config/category-map.js', './js/core/grid-utils.js', './js/systems/registry.js',
  './js/systems/ezbaro.js', './js/systems/pms.js', './js/systems/rcms.js',
  './js/core/calc-core.js', './js/core/auto-pair.js',
]) eval(fs.readFileSync(f, 'utf8'));

// budget: { 세목: [이월, 실행] }
function pms(id, name, budget) {
  const grid = [["세세세목", "발의액", "이월예산", "실행예산", "실적계"]];
  for (const [k, [c, e]] of Object.entries(budget)) grid.push([k, "0", String(c), String(e), "0"]);
  return { id, name, type: "PMS", grid };
}
// 이지바로 합성 그리드 (smoke-test.js와 같은 구조: 3열이 실행/실사용 공용이라 실적은 실행과 같게 잡힘 — 짝짓기는 실적을 안 씀)
function ez(id, name, budget) {
  const grid = [["연구비예실대비표"], ["세목", "승인예산", "실사용액"], ["구분", "전년도이월액", "현금"], ["", "", ""]];
  const ezName = { "연구재료 구입비": "연구재료비", "회의비": "연구활동비", "학생인건비": "(일반)학생인건비" };
  for (const [k, [c, e]] of Object.entries(budget)) grid.push([ezName[k] || k, String(c), String(e)]);
  return { id, name, type: "EZBARO", grid };
}

const A = { "학생인건비": [0, 6500000], "연구재료 구입비": [49000000, 279000000], "회의비": [18000000, 78000000], "간접비": [0, 197000000] };
const B = { "학생인건비": [0, 1000000], "연구재료 구입비": [5000000, 30000000], "회의비": [2000000, 12000000], "간접비": [0, 9000000] };
const C = { "학생인건비": [0, 50000000], "연구재료 구입비": [0, 80000000], "회의비": [0, 40000000], "간접비": [0, 30000000] };
// C와 대부분 같지만 연구재료비만 일부 다름 (유사도 약 0.84)
const C2 = { ...C, "연구재료 구입비": [0, 50000000] };

let failed = 0;
function check(title, got, want) {
  const g = got.map((p) => `${p.pmsId}-${p.ezId}`).sort().join(",");
  const w = want.slice().sort().join(",");
  const ok = g === w;
  if (!ok) failed++;
  console.log(`${ok ? "✅" : "❌"} ${title}  →  ${g || "(없음)"}${ok ? "" : `  (기대: ${w || "(없음)"})`}`);
}

// 1) 파일명에 코드 없음, 예산이 서로 뚜렷이 다름 → 3쌍 모두 자동 (업로드 순서 섞음)
check("예산만으로 3쌍", AutoPair.suggest([
  pms(1, "pms_a.xlsx", A), pms(2, "pms_b.xlsx", B), pms(3, "pms_c.xlsx", C),
  ez(11, "ez_c.xlsx", C), ez(12, "ez_a.xlsx", A), ez(13, "ez_b.xlsx", B),
]), ["1-12", "2-13", "3-11"]);

// 2) 예산이 일부 다르고(0.84) 코드도 없음 → 자동으로 안 묶음
check("예산 일부 다름 + 코드 없음 → 보류", AutoPair.suggest([
  pms(1, "pms_a.xlsx", A), pms(3, "pms_c.xlsx", C),
  ez(11, "ez_c.xlsx", C2), ez(12, "ez_a.xlsx", A),
]), ["1-12"]);

// 3) 예산이 일부 달라도 과제코드가 같으면 묶음
check("예산 일부 다름 + 코드 같음 → 자동", AutoPair.suggest([
  pms(1, "실행과제 예실대비표_26AB1001_홍길동.xlsx", A), pms(3, "실행과제 예실대비표_26CD2002_김철수.xlsx", C),
  ez(11, "이지바로예산_26CD2002.xlsx", C2), ez(12, "이지바로예산_26AB1001.xlsx", A),
]), ["1-12", "3-11"]);

// 4) 예산이 똑같은 과제 2개 + 코드 없음 → 둘 다 애매해서 보류
check("같은 예산 2과제 + 코드 없음 → 보류", AutoPair.suggest([
  pms(1, "p1.xlsx", A), pms(2, "p2.xlsx", A), ez(11, "e1.xlsx", A), ez(12, "e2.xlsx", A),
]), []);

// 5) 예산이 똑같은 과제 2개라도 코드가 있으면 구분
check("같은 예산 2과제 + 코드로 구분", AutoPair.suggest([
  pms(1, "p_26EF3003.xlsx", A), pms(2, "p_26EF3004.xlsx", A), ez(11, "e_26EF3004.xlsx", A), ez(12, "e_26EF3003.xlsx", A),
]), ["1-12", "2-11"]);

// 6) 예산은 같아도 코드가 다르면 묶지 않음
check("코드 다름 → 제외", AutoPair.suggest([
  pms(1, "p_26EF3003.xlsx", A), ez(11, "e_26GH4005.xlsx", A),
]), []);

// 7) 이미 짝이 있는 파일은 건드리지 않음
check("기존 짝 유지", AutoPair.suggest([
  pms(1, "pms_a.xlsx", A), pms(2, "pms_b.xlsx", B), ez(12, "ez_a.xlsx", A), ez(13, "ez_b.xlsx", B),
], new Set([1, 12])), ["2-13"]);

// 8) 파일명 과제코드 추출
const codes = ["실행과제 예실대비표_26CD2002 _홍길동.xlsx", "20261214_(연구개발기관)연구비 집행현황목록_26GH4005_김철수.xlsx", "이지바로예산.xlsx"].map(AutoPair.projectCode);
const codeOk = JSON.stringify(codes) === JSON.stringify(["26CD2002", "26GH4005", null]);
if (!codeOk) failed++;
console.log(`${codeOk ? "✅" : "❌"} 과제코드 추출  →  ${JSON.stringify(codes)}`);

if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); }
console.log("\n✅ 자동 짝짓기 테스트 통과");
