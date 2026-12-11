#!/usr/bin/env node
// scripts/migrate-food-config-to-prod.mjs
//
// คัดลอก "การตั้งค่าอาหาร" (ร้าน / เมนู / หมวด / ชุดตัวเลือก / add-on / เครื่องดื่ม / set)
// จาก DB classroom_phase2 ไปยัง DB classroom (production)
// Copies the food CONFIGURATION from DB classroom_phase2 into DB classroom (production).
//
// ไม่แตะข้อมูลปฏิบัติการ (ผู้เรียน คลาส ออเดอร์ คูปอง log ฯลฯ) และไม่ลบเอกสารใด ๆ ทั้งสิ้น
// Never touches operational data (students, classes, orders, coupons, logs ...) and never deletes anything.
//
// URI อ่านจาก environment เท่านั้น (ไม่อ่าน .env.local):
// URIs come from the process environment ONLY (.env.local is not read):
//   SOURCE_MONGODB_URI  -> ต้องเป็น DB classroom_phase2 / must be DB classroom_phase2
//   TARGET_MONGODB_URI  -> ต้องเป็น DB classroom        / must be DB classroom
//
// PowerShell:
//   $env:SOURCE_MONGODB_URI='...'; $env:TARGET_MONGODB_URI='...'
//   node scripts/migrate-food-config-to-prod.mjs
//   node scripts/migrate-food-config-to-prod.mjs --apply --i-mean-production [--include-daysets] [--on-conflict=skip]
//
// ค่าเริ่มต้นคือ DRY RUN (อ่านอย่างเดียวทั้งสองฝั่ง) เขียนจริงต้องใส่ทั้ง --apply และ --i-mean-production
// Default is DRY RUN (read-only on both sides). Writing needs BOTH --apply and --i-mean-production.
//
// ต่อ collection (เทียบด้วย _id) / per collection (matched by _id):
//   insert      : มีใน source ไม่มีใน target -> insert ตามต้นฉบับ
//   same        : เหมือนกัน (ไม่นับ updatedAt, __v) -> ข้าม
//   conflict    : มีทั้งสองฝั่งแต่ต่างกัน -> แสดง diff; --apply ใช้ของ source (replaceOne)
//                 --on-conflict=skip = ไม่แตะเอกสารฝั่ง target
//   target-only : มีเฉพาะ target -> รายงานเท่านั้น ไม่ลบ
//   dangling    : เอกสาร source ที่อ้าง id (ร้าน/เมนู/หมวด/ชุดตัวเลือก/add-on/drink/set) ที่ไม่มีใน source
//                 -> --apply จะไม่เขียนเอกสารนั้น
//   key-clash   : insert ที่ชน unique key (restaurant+name) กับเอกสารอื่นใน target -> ไม่เขียน
//
// FoodDaySet (ปฏิทินอาหาร): ดูเฉพาะวัน (เวลาไทย) >= วันที่รัน, แสดงตารางรายวัน
//   เขียนเฉพาะเมื่อใส่ --include-daysets และเฉพาะวัน source-only เท่านั้น
//   วัน differs ไม่เขียนทับ — ให้แก้เองในหน้า admin · วันที่ผ่านมาแล้วไม่แตะเด็ดขาด
// FoodDaySet (food calendar): only Bangkok days >= run date; per-day table;
//   written only with --include-daysets and only for source-only days. `differs` days are never
//   overwritten (fix them in the admin UI). Past days are never touched.
//
// Indexes: --apply สร้าง index ของ model config + menudailystocks unique + adminusers kioskPinHmac_unique
//   บน target หลังคัดลอก · dry run แสดงเฉพาะรายการที่ยังขาด
//   With --apply, creates the config-model indexes plus the menudailystocks unique index and the
//   adminusers kioskPinHmac_unique index on target after copying; dry run lists the missing ones.
//
// รายงาน JSON เต็มเขียนไว้ที่ os.tmpdir() (ไม่อยู่ใน repo) — path พิมพ์ไว้ตอนจบ
// Full JSON report goes to os.tmpdir() (outside the repo); the path is printed at the end.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const { MongoClient, BSON } = require(path.join(REPO_ROOT, "node_modules/mongodb"));
const { EJSON } = BSON;

/* ---------------- args ---------------- */

const args = process.argv.slice(2);
const KNOWN = ["--apply", "--i-mean-production", "--include-daysets", "--on-conflict=skip", "--on-conflict=source"];
for (const a of args) {
  if (!KNOWN.includes(a)) die(`ไม่รู้จัก argument: ${a}  (unknown argument)`);
}
const APPLY_FLAG = args.includes("--apply");
const I_MEAN_PROD = args.includes("--i-mean-production");
const APPLY = APPLY_FLAG && I_MEAN_PROD;
const INCLUDE_DAYSETS = args.includes("--include-daysets");
const ON_CONFLICT = args.includes("--on-conflict=skip") ? "skip" : "source";

const SOURCE_DB = "classroom_phase2";
const TARGET_DB = "classroom";

function die(msg) {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

/* ---------------- env + guards (ก่อนต่อ DB / before any connection) ---------------- */

const SOURCE_URI = String(process.env.SOURCE_MONGODB_URI || "").trim();
const TARGET_URI = String(process.env.TARGET_MONGODB_URI || "").trim();

// โชว์ scheme + host เท่านั้น ไม่โชว์ credential / scheme + host only, no credentials
function maskUri(uri) {
  return String(uri)
    .replace(/(mongodb(?:\+srv)?:\/\/)[^@]*@/i, "$1***:***@")
    .replace(/\?.*$/, "");
}

// { hosts: "a.example.net,b.example.net", db: "<path db or ''>" }
function parseUri(uri) {
  const m = String(uri).match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/i);
  if (!m) return null;
  const hosts = m[1]
    .toLowerCase()
    .split(",")
    .map((h) => h.trim())
    .sort()
    .join(",");
  return { hosts, db: decodeURIComponent(m[2] || "") };
}

console.log("─".repeat(72));
console.log("Food config migration  classroom_phase2 -> classroom");
console.log(`  source : ${SOURCE_URI ? maskUri(SOURCE_URI) : "(unset)"}  db=${SOURCE_DB}`);
console.log(`  target : ${TARGET_URI ? maskUri(TARGET_URI) : "(unset)"}  db=${TARGET_DB}`);
console.log(
  `  mode   : ${APPLY ? "APPLY (เขียนจริงบน PRODUCTION)" : "DRY RUN (อ่านอย่างเดียว / read-only)"}`,
);
console.log(`  daysets: ${INCLUDE_DAYSETS ? "include source-only future days" : "report only"}`);
console.log(`  conflict: ${ON_CONFLICT === "skip" ? "skip (target untouched)" : "source wins (replaceOne)"}`);
console.log("─".repeat(72));

if (APPLY_FLAG && !I_MEAN_PROD) die("--apply ต้องใส่คู่กับ --i-mean-production (refusing: --apply needs --i-mean-production)");
if (!APPLY_FLAG && I_MEAN_PROD) die("--i-mean-production ใส่ได้เฉพาะคู่กับ --apply");
if (!SOURCE_URI) die("ไม่พบ SOURCE_MONGODB_URI ใน environment");
if (!TARGET_URI) die("ไม่พบ TARGET_MONGODB_URI ใน environment");

const srcParsed = parseUri(SOURCE_URI);
const tgtParsed = parseUri(TARGET_URI);
if (!srcParsed) die("SOURCE_MONGODB_URI ไม่ใช่ mongodb:// หรือ mongodb+srv://");
if (!tgtParsed) die("TARGET_MONGODB_URI ไม่ใช่ mongodb:// หรือ mongodb+srv://");

// same host+db: URI เดียวกัน หรือ host เดียวกันและ db ใน path เดียวกัน
const srcEffDb = srcParsed.db || SOURCE_DB;
const tgtEffDb = tgtParsed.db || TARGET_DB;
if (
  SOURCE_URI === TARGET_URI ||
  (srcParsed.hosts === tgtParsed.hosts && srcEffDb === tgtEffDb)
) {
  die(
    `REFUSED: source and target resolve to the same host+db ` +
      `(${maskUri(SOURCE_URI)} db=${srcEffDb}) — ไม่ทำงานเมื่อต้นทางกับปลายทางเป็นที่เดียวกัน`,
  );
}
if (srcParsed.db && srcParsed.db !== SOURCE_DB) {
  die(`REFUSED: SOURCE_MONGODB_URI ชี้ db "${srcParsed.db}" แต่ต้องเป็น "${SOURCE_DB}"`);
}
if (tgtParsed.db && tgtParsed.db !== TARGET_DB) {
  die(`REFUSED: TARGET_MONGODB_URI ชี้ db "${tgtParsed.db}" แต่ต้องเป็น "${TARGET_DB}"`);
}

/* ---------------- model facts (อ่านจาก src/models/ — ห้ามเดา) ---------------- */

// CONFIG collections, in copy order (parents before children).
// refs: path -> collection the id must exist in (in SOURCE).
const CONFIG = [
  { coll: "restaurants", model: "Restaurant", refs: [] },
  { coll: "foodaddons", model: "FoodAddon", refs: [["restaurant", "restaurants"]], uniqueKey: ["restaurant", "name"] },
  { coll: "fooddrinks", model: "FoodDrink", refs: [["restaurant", "restaurants"]], uniqueKey: ["restaurant", "name"] },
  { coll: "foodmenucategories", model: "FoodMenuCategory", refs: [["restaurant", "restaurants"]] },
  {
    coll: "foodoptionsets",
    model: "FoodOptionSet",
    refs: [["restaurant", "restaurants"]],
    uniqueKey: ["restaurant", "name"],
  },
  {
    coll: "foodmenus",
    model: "FoodMenu",
    refs: [
      ["restaurant", "restaurants"],
      ["addonIds[]", "foodaddons"],
      ["drinkIds[]", "fooddrinks"],
      ["categoryIds[]", "foodmenucategories"],
      ["optionGroups[].sourceSetId", "foodoptionsets"],
    ],
  },
  {
    coll: "foodsets",
    model: "FoodSet",
    refs: [
      ["restaurant", "restaurants"],
      ["menuIds[]", "foodmenus"],
    ],
  },
];

const DAYSET_COLL = "fooddaysets";
const DAYSET_REFS = [
  ["entries[].restaurant", "restaurants"],
  ["entries[].set", "foodsets"],
];

// Index ที่ Mongoose จะสร้างจาก model (ชื่อตามที่ Mongoose / MongoDB ตั้ง)
// Indexes declared by the models, named as Mongoose would name them.
const INDEXES = {
  restaurants: [],
  foodaddons: [
    { key: { restaurant: 1 }, options: {} },
    { key: { restaurant: 1, name: 1 }, options: { unique: true } },
  ],
  fooddrinks: [
    { key: { restaurant: 1 }, options: {} },
    { key: { restaurant: 1, name: 1 }, options: { unique: true } },
  ],
  foodmenucategories: [
    { key: { restaurant: 1 }, options: {} },
    { key: { restaurant: 1, sortOrder: 1 }, options: {} },
  ],
  foodoptionsets: [
    { key: { restaurant: 1 }, options: {} },
    { key: { restaurant: 1, name: 1 }, options: { unique: true } },
  ],
  foodmenus: [
    { key: { restaurant: 1 }, options: {} },
    { key: { isActive: 1 }, options: {} },
    { key: { categoryIds: 1 }, options: {} },
    { key: { restaurant: 1, name: 1 }, options: {} }, // unique: false in the model
  ],
  foodsets: [{ key: { restaurant: 1 }, options: {} }],
  // date: unique (field) — schema.index({date:1}) is the same key and is covered by it
  fooddaysets: [
    { key: { date: 1 }, options: { unique: true } },
    { key: { dayYMD: 1 }, options: { unique: true, sparse: true } },
  ],
  // phase2 indexes Mongoose would otherwise build lazily
  menudailystocks: [{ key: { restaurant: 1, menu: 1, dayYMD: 1 }, options: { unique: true } }],
  adminusers: [
    {
      key: { kioskPinHmac: 1 },
      options: {
        unique: true,
        name: "kioskPinHmac_unique",
        partialFilterExpression: { kioskPinHmac: { $type: "string" } },
      },
    },
  ],
};

function defaultIndexName(key) {
  return Object.entries(key)
    .map(([k, v]) => `${k}_${v}`)
    .join("_");
}

/* ---------------- helpers ---------------- */

const bkkFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
// ตรงกับ scripts/backfill-fooddayset-dayymd.mjs / src/lib/lunchConfig.js
function toBkkYMD(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  return bkkFmt.format(d);
}

const IGNORE_KEYS = new Set(["updatedAt", "__v"]);

// canonical JSON: keys sorted, BSON types in canonical EJSON
function canon(v) {
  const plain = EJSON.serialize(v, { relaxed: false });
  const sortDeep = (x) => {
    if (Array.isArray(x)) return x.map(sortDeep);
    if (x && typeof x === "object") {
      const o = {};
      for (const k of Object.keys(x).sort()) o[k] = sortDeep(x[k]);
      return o;
    }
    return x;
  };
  return JSON.stringify(sortDeep(plain));
}

function stripIgnored(doc) {
  const o = {};
  for (const k of Object.keys(doc)) if (!IGNORE_KEYS.has(k)) o[k] = doc[k];
  return o;
}

function short(v) {
  if (v === undefined) return "(absent)";
  const s = canon(v);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}

function topLevelDiff(src, tgt) {
  const keys = new Set([...Object.keys(src), ...Object.keys(tgt)]);
  const out = [];
  for (const k of [...keys].sort()) {
    if (IGNORE_KEYS.has(k)) continue;
    const a = src[k];
    const b = tgt[k];
    if (canon(a ?? null) === canon(b ?? null) && (a === undefined) === (b === undefined)) continue;
    if (Array.isArray(a) || Array.isArray(b)) {
      out.push({ key: k, target: `len ${Array.isArray(b) ? b.length : short(b)}`, source: `len ${Array.isArray(a) ? a.length : short(a)}` });
    } else {
      out.push({ key: k, target: short(b), source: short(a) });
    }
  }
  return out;
}

// path like "addonIds[]" / "optionGroups[].sourceSetId" / "entries[].set"
function collectIds(doc, p) {
  const parts = p.split(".");
  let cur = [doc];
  for (const part of parts) {
    const isArr = part.endsWith("[]");
    const key = isArr ? part.slice(0, -2) : part;
    const next = [];
    for (const c of cur) {
      if (!c || typeof c !== "object") continue;
      const v = c[key];
      if (isArr) {
        if (Array.isArray(v)) next.push(...v);
      } else next.push(v);
    }
    cur = next;
  }
  return cur.filter((x) => x !== null && x !== undefined && x !== "").map(String);
}

function idOf(d) {
  return String(d._id);
}

/* ---------------- run ---------------- */

const report = {
  startedAt: new Date().toISOString(),
  mode: APPLY ? "apply" : "dry-run",
  includeDaysets: INCLUDE_DAYSETS,
  onConflict: ON_CONFLICT,
  source: { uri: maskUri(SOURCE_URI), db: SOURCE_DB },
  target: { uri: maskUri(TARGET_URI), db: TARGET_DB },
  collections: {},
  daysets: null,
  indexes: [],
  writes: [],
};

const srcClient = new MongoClient(SOURCE_URI, { serverSelectionTimeoutMS: 15000 });
const tgtClient = new MongoClient(TARGET_URI, { serverSelectionTimeoutMS: 15000 });

let exitCode = 0;

try {
  await srcClient.connect();
  await tgtClient.connect();

  const src = srcClient.db(SOURCE_DB);
  const tgt = tgtClient.db(TARGET_DB);

  if (src.databaseName !== SOURCE_DB) die(`REFUSED: source databaseName = ${src.databaseName}`);
  if (tgt.databaseName !== TARGET_DB) die(`REFUSED: target databaseName = ${tgt.databaseName}`);
  if (src.databaseName === tgt.databaseName) die("REFUSED: source and target resolve to the same db");

  // ---- load source + target config ----
  const srcDocs = {};
  const tgtDocs = {};
  for (const c of CONFIG) {
    srcDocs[c.coll] = await src.collection(c.coll).find({}).toArray();
    tgtDocs[c.coll] = await tgt.collection(c.coll).find({}).toArray();
  }
  const srcIdSets = Object.fromEntries(
    Object.entries(srcDocs).map(([k, docs]) => [k, new Set(docs.map(idOf))]),
  );

  // ---- per-collection plan ----
  const plans = {};
  for (const c of CONFIG) {
    const sMap = new Map(srcDocs[c.coll].map((d) => [idOf(d), d]));
    const tMap = new Map(tgtDocs[c.coll].map((d) => [idOf(d), d]));

    const plan = { insert: [], same: [], conflict: [], targetOnly: [], dangling: [], keyClash: [] };

    // dangling refs (source doc -> id missing in source)
    const danglingById = new Map();
    for (const d of srcDocs[c.coll]) {
      const missing = [];
      for (const [p, refColl] of c.refs) {
        for (const id of collectIds(d, p)) {
          if (!srcIdSets[refColl].has(id)) missing.push({ path: p, collection: refColl, id });
        }
      }
      if (missing.length) danglingById.set(idOf(d), missing);
    }

    // unique natural key in target, to catch insert clashes (different _id, same restaurant+name)
    const tgtKeyMap = new Map();
    if (c.uniqueKey) {
      for (const t of tgtDocs[c.coll]) tgtKeyMap.set(c.uniqueKey.map((k) => String(t[k])).join("|"), idOf(t));
    }

    for (const [id, s] of sMap) {
      const t = tMap.get(id);
      const dangling = danglingById.get(id);
      if (!t) {
        if (dangling) {
          plan.dangling.push({ _id: id, name: s.name, action: "insert", missing: dangling });
          continue;
        }
        if (c.uniqueKey) {
          const k = c.uniqueKey.map((kk) => String(s[kk])).join("|");
          const other = tgtKeyMap.get(k);
          if (other && other !== id) {
            plan.keyClash.push({ _id: id, name: s.name, key: k, targetId: other });
            continue;
          }
        }
        plan.insert.push({ _id: id, name: s.name, doc: s });
      } else if (canon(stripIgnored(s)) === canon(stripIgnored(t))) {
        plan.same.push({ _id: id, name: s.name });
      } else {
        const entry = { _id: id, name: s.name ?? t.name, diff: topLevelDiff(s, t), doc: s };
        if (dangling) plan.dangling.push({ _id: id, name: entry.name, action: "replace", missing: dangling });
        else plan.conflict.push(entry);
      }
    }
    for (const [id, t] of tMap) if (!sMap.has(id)) plan.targetOnly.push({ _id: id, name: t.name });

    plans[c.coll] = plan;
  }

  // ---- print per-collection ----
  console.log("\nCONFIG collections (source -> target)\n");
  console.log(
    "  collection".padEnd(24) +
      "src".padStart(6) +
      "tgt".padStart(6) +
      "insert".padStart(8) +
      "same".padStart(7) +
      "conflict".padStart(10) +
      "tgt-only".padStart(10) +
      "dangling".padStart(10) +
      "keyclash".padStart(10),
  );
  for (const c of CONFIG) {
    const p = plans[c.coll];
    console.log(
      `  ${c.coll}`.padEnd(24) +
        String(srcDocs[c.coll].length).padStart(6) +
        String(tgtDocs[c.coll].length).padStart(6) +
        String(p.insert.length).padStart(8) +
        String(p.same.length).padStart(7) +
        String(p.conflict.length).padStart(10) +
        String(p.targetOnly.length).padStart(10) +
        String(p.dangling.length).padStart(10) +
        String(p.keyClash.length).padStart(10),
    );
  }

  for (const c of CONFIG) {
    const p = plans[c.coll];
    if (p.conflict.length) {
      console.log(`\n⚠️  conflicts in ${c.coll} (${ON_CONFLICT === "skip" ? "will SKIP" : "source wins"}):`);
      for (const e of p.conflict) {
        console.log(`  ${e._id}  ${e.name ?? ""}`);
        for (const d of e.diff) console.log(`      ${d.key}: target=${d.target}  source=${d.source}`);
      }
    }
    if (p.dangling.length) {
      console.log(`\n❌ dangling refs in ${c.coll} — these docs will NOT be written:`);
      for (const e of p.dangling) {
        console.log(`  ${e._id}  ${e.name ?? ""}  (${e.action})`);
        for (const m of e.missing) console.log(`      ${m.path} -> ${m.collection} ${m.id} (missing in source)`);
      }
    }
    if (p.keyClash.length) {
      console.log(`\n❌ unique-key clash in ${c.coll} — these inserts will NOT be written:`);
      for (const e of p.keyClash) console.log(`  ${e._id}  "${e.name}"  clashes with target ${e.targetId}`);
    }
    if (p.targetOnly.length) {
      console.log(`\nℹ️  target-only in ${c.coll} (kept, never deleted): ${p.targetOnly.length}`);
      for (const e of p.targetOnly.slice(0, 20)) console.log(`  ${e._id}  ${e.name ?? ""}`);
      if (p.targetOnly.length > 20) console.log(`  ... +${p.targetOnly.length - 20} more (see JSON report)`);
    }
  }

  // ---- FoodDaySet ----
  const todayYMD = toBkkYMD(new Date());
  const nameMap = new Map();
  for (const r of tgtDocs.restaurants) nameMap.set(idOf(r), r.name);
  for (const r of srcDocs.restaurants) nameMap.set(idOf(r), r.name); // source names win for display

  const dayKey = (d) => d.dayYMD || toBkkYMD(d.date);
  const isLive = (d) => !d.supersededBy;

  const srcDays = (await src.collection(DAYSET_COLL).find({}).toArray()).filter(isLive);
  const tgtAllDays = await tgt.collection(DAYSET_COLL).find({}).toArray();
  const tgtDays = tgtAllDays.filter(isLive);
  const tgtDayIds = new Set(tgtAllDays.map(idOf));

  const group = (docs) => {
    const m = new Map();
    for (const d of docs) {
      const k = dayKey(d);
      if (!k || k < todayYMD) continue; // past days: never touched
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(d);
    }
    return m;
  };
  const sDays = group(srcDays);
  const tDays = group(tgtDays);

  const summarize = (d) => {
    if (!d) return "-";
    const es = d.entries || [];
    const parts = es.map((e) => `${nameMap.get(String(e.restaurant)) || String(e.restaurant)}:${e.mode || "set"}`);
    return `${es.length} [${parts.join(", ")}]`;
  };
  const normEntries = (d) =>
    canon(
      (d.entries || [])
        .map((e) => ({ r: String(e.restaurant), s: e.set ? String(e.set) : null, m: e.mode || "set" }))
        .sort((a, b) => (a.r + a.m).localeCompare(b.r + b.m)),
    );

  const dayRows = [];
  const allDays = [...new Set([...sDays.keys(), ...tDays.keys()])].sort();
  for (const ymd of allDays) {
    const s = sDays.get(ymd) || [];
    const t = tDays.get(ymd) || [];
    let status;
    if (s.length > 1 || t.length > 1) status = "ambiguous";
    else if (s.length && !t.length) status = "source-only";
    else if (!s.length && t.length) status = "target-only";
    else status = normEntries(s[0]) === normEntries(t[0]) ? "same" : "differs";

    const row = {
      dayYMD: ymd,
      status,
      source: s.map(summarize).join(" | ") || "-",
      target: t.map(summarize).join(" | ") || "-",
      sourceIds: s.map(idOf),
      targetIds: t.map(idOf),
    };

    if (status === "source-only") {
      const missing = [];
      for (const [p, refColl] of DAYSET_REFS) {
        for (const id of collectIds(s[0], p)) {
          if (!srcIdSets[refColl].has(id)) missing.push({ path: p, collection: refColl, id });
        }
      }
      if (missing.length) {
        row.status = "source-only-dangling";
        row.missing = missing;
      } else if (tgtDayIds.has(idOf(s[0]))) {
        row.status = "source-only-id-taken";
      } else {
        row.doc = s[0];
      }
    }
    dayRows.push(row);
  }

  console.log(`\nFoodDaySet (fooddaysets) — Bangkok days >= ${todayYMD}\n`);
  console.log("  dayYMD      status                 source / target");
  for (const r of dayRows) {
    console.log(`  ${r.dayYMD}  ${r.status.padEnd(22)} S: ${r.source}`);
    console.log(`  ${"".padEnd(10)}  ${"".padEnd(22)} T: ${r.target}`);
    if (r.missing) for (const m of r.missing) console.log(`      dangling ${m.path} -> ${m.collection} ${m.id}`);
  }
  const differs = dayRows.filter((r) => r.status === "differs" || r.status === "ambiguous");
  if (differs.length) {
    console.log(`\n⚠️  ${differs.length} day(s) differ — NOT overwritten; fix in admin UI: ${differs.map((r) => r.dayYMD).join(", ")}`);
  }
  const daysToInsert = dayRows.filter((r) => r.status === "source-only" && r.doc);
  console.log(
    `  source-only days insertable: ${daysToInsert.length}` +
      (INCLUDE_DAYSETS ? "" : "  (needs --include-daysets)"),
  );

  // ---- indexes (missing on target) ----
  const idxPlan = [];
  for (const [coll, list] of Object.entries(INDEXES)) {
    let existing = [];
    try {
      existing = await tgt.collection(coll).indexes();
    } catch {
      existing = []; // collection does not exist yet
    }
    for (const ix of list) {
      const name = ix.options.name || defaultIndexName(ix.key);
      const keyJson = JSON.stringify(ix.key);
      const sameKey = existing.find((e) => JSON.stringify(e.key) === keyJson);
      let state = "missing";
      let note = "";
      if (sameKey) {
        state = "present";
        if (sameKey.name !== name) note = `exists as "${sameKey.name}"`;
        if (!!sameKey.unique !== !!ix.options.unique) note += `${note ? "; " : ""}unique differs (target=${!!sameKey.unique})`;
      }
      idxPlan.push({ coll, name, key: ix.key, options: ix.options, state, note });
    }
  }
  const missingIdx = idxPlan.filter((i) => i.state === "missing");
  console.log(`\nIndexes on target: ${idxPlan.length - missingIdx.length} present, ${missingIdx.length} missing`);
  for (const i of missingIdx) console.log(`  MISSING ${i.coll}.${i.name}  ${JSON.stringify(i.key)} ${JSON.stringify(i.options)}`);
  for (const i of idxPlan.filter((x) => x.note)) console.log(`  note    ${i.coll}.${i.name}: ${i.note}`);

  // ---- apply ----
  if (APPLY) {
    console.log("\n=== APPLY ===");
    for (const c of CONFIG) {
      const p = plans[c.coll];
      const coll = tgt.collection(c.coll);
      let ins = 0;
      let rep = 0;
      for (const e of p.insert) {
        try {
          await coll.insertOne(e.doc);
          ins++;
          report.writes.push({ coll: c.coll, _id: e._id, op: "insert", ok: true });
        } catch (err) {
          exitCode = 2;
          report.writes.push({ coll: c.coll, _id: e._id, op: "insert", ok: false, error: err.message });
          console.log(`  ❌ ${c.coll} insert ${e._id}: ${err.message}`);
        }
      }
      if (ON_CONFLICT === "source") {
        for (const e of p.conflict) {
          try {
            await coll.replaceOne({ _id: e.doc._id }, e.doc);
            rep++;
            report.writes.push({ coll: c.coll, _id: e._id, op: "replace", ok: true });
          } catch (err) {
            exitCode = 2;
            report.writes.push({ coll: c.coll, _id: e._id, op: "replace", ok: false, error: err.message });
            console.log(`  ❌ ${c.coll} replace ${e._id}: ${err.message}`);
          }
        }
      }
      if (p.dangling.length) console.log(`  ${c.coll}: refused ${p.dangling.length} doc(s) with dangling refs`);
      if (p.keyClash.length) console.log(`  ${c.coll}: refused ${p.keyClash.length} doc(s) with unique-key clash`);
      console.log(`  ${c.coll}: inserted ${ins}, replaced ${rep}`);
    }

    if (INCLUDE_DAYSETS) {
      const coll = tgt.collection(DAYSET_COLL);
      let ins = 0;
      for (const r of daysToInsert) {
        const doc = { ...r.doc };
        if (!doc.dayYMD) doc.dayYMD = r.dayYMD; // read paths look up by dayYMD
        try {
          await coll.insertOne(doc);
          ins++;
          report.writes.push({ coll: DAYSET_COLL, _id: idOf(doc), dayYMD: r.dayYMD, op: "insert", ok: true });
        } catch (err) {
          exitCode = 2;
          report.writes.push({ coll: DAYSET_COLL, _id: idOf(doc), dayYMD: r.dayYMD, op: "insert", ok: false, error: err.message });
          console.log(`  ❌ ${DAYSET_COLL} insert ${r.dayYMD}: ${err.message}`);
        }
      }
      console.log(`  ${DAYSET_COLL}: inserted ${ins} source-only future day(s)`);
    } else {
      console.log(`  ${DAYSET_COLL}: skipped (no --include-daysets)`);
    }

    for (const i of missingIdx) {
      const opts = { ...i.options, name: i.name };
      try {
        await tgt.collection(i.coll).createIndex(i.key, opts);
        i.created = true;
        console.log(`  index created ${i.coll}.${i.name}`);
      } catch (err) {
        exitCode = 2;
        i.error = err.message;
        console.log(`  ❌ index ${i.coll}.${i.name}: ${err.message}`);
      }
    }
  } else {
    console.log(
      "\nDRY RUN: nothing written. To write: --apply --i-mean-production [--include-daysets] [--on-conflict=skip]",
    );
  }

  // ---- report ----
  for (const c of CONFIG) {
    const p = plans[c.coll];
    report.collections[c.coll] = {
      sourceCount: srcDocs[c.coll].length,
      targetCount: tgtDocs[c.coll].length,
      insert: p.insert.map(({ _id, name }) => ({ _id, name })),
      same: p.same.length,
      conflict: p.conflict.map(({ _id, name, diff }) => ({ _id, name, diff })),
      targetOnly: p.targetOnly,
      dangling: p.dangling,
      keyClash: p.keyClash,
    };
  }
  report.daysets = { todayYMD, rows: dayRows.map(({ doc, ...rest }) => rest) };
  report.indexes = idxPlan;
} catch (err) {
  exitCode = 1;
  report.error = err.message;
  console.error(`\n❌ ${err.message}`);
} finally {
  await srcClient.close().catch(() => {});
  await tgtClient.close().catch(() => {});
  report.finishedAt = new Date().toISOString();
  const stamp = report.startedAt.replace(/[:.]/g, "-");
  const out = path.join(os.tmpdir(), `migrate-food-config-${report.mode}-${stamp}.json`);
  fs.writeFileSync(out, EJSON.stringify(report, null, 2, { relaxed: true }));
  console.log(`\nJSON report: ${out}`);
  console.log(exitCode === 0 ? "DONE\n" : `DONE with errors (exit ${exitCode})\n`);
  process.exit(exitCode);
}
