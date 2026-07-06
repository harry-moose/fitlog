import { useState, useEffect, useCallback, useRef } from "react";

// ─── GOOGLE SHEETS CONFIG ─────────────────────────────────────────────
const SCRIPT_URL_KEY = "fitlog_script_url";

function loadScriptUrl() {
  try { return localStorage.getItem(SCRIPT_URL_KEY) || ""; } catch { return ""; }
}
function saveScriptUrl(url) {
  try { localStorage.setItem(SCRIPT_URL_KEY, url); } catch {}
}

async function syncToSheets(scriptUrl, dayData, dayType, schedule) {
  if (!scriptUrl) throw new Error("No Script URL set. Go to Settings tab.");
  const logged = dayData.logged || {};
  const meals  = schedule.filter(i => i.type === "meal" && logged[i.id]).length;
  const total  = schedule.filter(i => i.type === "meal").length;
  const workout = schedule.some(i => i.type === "workout" && logged[i.id]);
  const seeds   = !!(logged["seeds"] || logged["soak_seeds"]);
  const done    = schedule.filter(i => i.type !== "info" && logged[i.id]).length;
  const all     = schedule.filter(i => i.type !== "info").length;
  const progress = Math.round((done / Math.max(1, all)) * 100);
  const payload = {
    date:     new Date().toISOString().slice(0,10),
    dayType:  dayType.charAt(0).toUpperCase() + dayType.slice(1),
    meals:    meals + "/" + total,
    workout:  workout ? "Yes" : "No",
    sleep:    dayData.sleep || "",
    water:    (dayData.water || 0) * 250,
    weight:   dayData.weight || "",
    seeds:    seeds ? "Yes" : "No",
    progress: progress + "%",
    notes:    dayData.notes || ""
  };
  await fetch(scriptUrl, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify(payload),
  });
  return true;
}

// Fetch all rows back from the sheet (GET supports CORS on Apps Script)
async function fetchFromSheets(scriptUrl) {
  if (!scriptUrl) throw new Error("No Script URL set. Go to Settings tab.");
  const res = await fetch(scriptUrl);
  if (!res.ok) throw new Error("Could not reach the sheet (status " + res.status + ").");
  const json = await res.json();
  if (json.result !== "success") throw new Error(json.error || "Sheet returned an error.");
  return json.data || [];
}

// ─── PERSISTENT STORAGE ───────────────────────────────────────────────
const STORE_KEY = "fitlog_data_v1";

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function saveStore(data) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch {}
}

// ─── SCHEDULE DATA ────────────────────────────────────────────────────
const WEEKDAY_SCHEDULE = [
  { id: "seeds",       time: "06:30", label: "Soaked seeds + lemon water",       emoji: "🌱", type: "seeds" },
  { id: "breakfast",   time: "07:15", label: "Breakfast",                         emoji: "🥣", type: "meal",
    detail: "Oats + whey + Greek yogurt + banana + almonds" },
  { id: "travel_snack",time: "08:50", label: "Travel snack (commute)",            emoji: "🍎", type: "meal",
    detail: "Apple + mixed nuts in bag" },
  { id: "lunch",       time: "13:00", label: "Lunch",                             emoji: "🍛", type: "meal",
    detail: "Dal + rajma + paneer + brown rice + avocado salad" },
  { id: "preworkout",  time: "16:00", label: "Pre-workout snack",                 emoji: "🥤", type: "meal",
    detail: "Whey shake + banana" },
  { id: "gym",         time: "18:00", label: "GYM SESSION",                       emoji: "🏋️", type: "workout",
    detail: "60–75 min weights + 15–20 min cardio" },
  { id: "dinner",      time: "20:20", label: "Dinner",                            emoji: "🍽️", type: "meal",
    detail: "Tofu/paneer + vegetables + dal + chapati + ¼ avocado" },
  { id: "bed_snack",   time: "21:30", label: "Before bed: milk + supplements",   emoji: "🥛", type: "meal",
    detail: "Full cream milk + magnesium + B12" },
  { id: "sleep",       time: "22:00", label: "SLEEP",                             emoji: "🛏️", type: "sleep",
    detail: "Target: 10 PM → 6:30 AM = 8.5 hrs" },
  { id: "soak_seeds",  time: "22:00", label: "Soak tomorrow's seeds",            emoji: "🫙", type: "seeds",
    detail: "2 min — chia + flax + fig + pumpkin seeds" },
  { id: "water",       time: null,    label: "Water intake",                      emoji: "💧", type: "water" },
  { id: "weight",      time: null,    label: "Log weight (Mon only)",             emoji: "⚖️", type: "weight" },
];

const SATURDAY_SCHEDULE = [
  { id: "seeds",       time: "06:30", label: "Soaked seeds + lemon water",       emoji: "🌱", type: "seeds" },
  { id: "breakfast",   time: "07:00", label: "Breakfast (bigger portion)",        emoji: "🥣", type: "meal",
    detail: "Oats + whey + Greek yogurt + banana — larger serving" },
  { id: "leave_work",  time: "07:35", label: "Leave for work (25 min travel)",   emoji: "🚌", type: "info",
    detail: "Saturday shift starts 8 AM — leave by 7:35 AM" },
  { id: "work_start",  time: "08:00", label: "Work begins",                       emoji: "💼", type: "info" },
  { id: "midsnack",    time: "10:30", label: "Mid-morning snack at work",         emoji: "🍎", type: "meal",
    detail: "Paneer 100g + apple + buttermilk — pre-packed" },
  { id: "work_end",    time: "13:00", label: "Work ends — head home (25 min)",   emoji: "✅", type: "info" },
  { id: "lunch",       time: "13:30", label: "Lunch",                             emoji: "🍛", type: "meal",
    detail: "Dal + paneer + rice/chapati + avocado salad — full meal" },
  { id: "sleep",       time: "14:30", label: "SLEEP (pre-night shift)",           emoji: "🛏️", type: "sleep",
    detail: "2:30 PM → 10:00 PM = 7.5 hrs. Blackout room + DND." },
  { id: "wake",        time: "22:00", label: "Wake up — alarm",                   emoji: "⏰", type: "info",
    detail: "Do NOT sleep past 10:30 PM" },
  { id: "preshift",    time: "22:30", label: "Light pre-shift meal",              emoji: "🍽️", type: "meal",
    detail: "Dal + vegetables + 1 chapati. Nothing heavy." },
  { id: "pack_snack",  time: "23:15", label: "Pack night snack bag",              emoji: "🎒", type: "info",
    detail: "Greek yogurt + 25g nuts — for 3 AM at work" },
  { id: "leave_shift", time: "23:35", label: "Leave for Sunday shift (25 min)",  emoji: "🚌", type: "info",
    detail: "Night shift starts 12 AM Sunday" },
  { id: "water",       time: null,    label: "Water intake",                      emoji: "💧", type: "water" },
  { id: "soak_seeds",  time: "23:00", label: "Soak Sunday seeds",                emoji: "🫙", type: "seeds",
    detail: "Quick 2 min — so Sunday evening has seeds ready" },
];

const SUNDAY_SCHEDULE = [
  { id: "shift_start", time: "00:00", label: "Night shift begins",               emoji: "💼", type: "info",
    detail: "Stay hydrated. Sip water throughout." },
  { id: "night_snack", time: "03:00", label: "Night snack (at work)",            emoji: "🥜", type: "meal",
    detail: "Greek yogurt + mixed nuts — from bag you packed" },
  { id: "breakfast",   time: "07:00", label: "Breakfast at work",                emoji: "🥣", type: "meal",
    detail: "Overnight oats + whey + banana — pre-made" },
  { id: "shift_end",   time: "13:00", label: "Shift ends — head home (25 min)", emoji: "✅", type: "info",
    detail: "Go home DIRECTLY. No stops. Sleep is priority." },
  { id: "post_meal",   time: "13:30", label: "Light meal before sleep",          emoji: "🍽️", type: "meal",
    detail: "Protein shake OR dal + chapati. Quick." },
  { id: "sleep1",      time: "13:30", label: "SLEEP BLOCK 1",                    emoji: "🛏️", type: "sleep",
    detail: "1:30 PM → 8:30 PM = 7 hours. Blackout + eye mask + DND." },
  { id: "wake1",       time: "20:30", label: "Wake up — alarm at 8:30 PM",      emoji: "⏰", type: "info",
    detail: "Get up even if groggy. Open curtains immediately." },
  { id: "dinner",      time: "21:00", label: "Dinner",                           emoji: "🍽️", type: "meal",
    detail: "Dal + paneer/tofu + vegetables + ¼ avocado" },
  { id: "walk",        time: "21:30", label: "Gentle 15–20 min walk",            emoji: "🚶", type: "workout",
    detail: "Outdoors. Slow pace. Resets body clock." },
  { id: "bed_drink",   time: "22:30", label: "Warm milk + magnesium + B12",     emoji: "🥛", type: "meal",
    detail: "Full cream milk. Take supplements." },
  { id: "soak_seeds",  time: "22:30", label: "Soak Monday's seeds",             emoji: "🫙", type: "seeds",
    detail: "2 min — ready for 6:30 AM Monday" },
  { id: "sleep2",      time: "23:00", label: "SLEEP BLOCK 2",                   emoji: "🛏️", type: "sleep",
    detail: "11 PM → 6:30 AM = 7.5 hrs. Back to normal for Monday." },
  { id: "water",       time: null,    label: "Water intake",                     emoji: "💧", type: "water" },
];

// ─── COLORS & THEME ───────────────────────────────────────────────────
const T = {
  bg:       "#0F0F0F",
  surface:  "#181818",
  card:     "#1E1E1E",
  border:   "#2A2A2A",
  orange:   "#E8500A",
  orangeD:  "#B83D08",
  green:    "#22C55E",
  blue:     "#3B82F6",
  purple:   "#A855F7",
  teal:     "#14B8A6",
  yellow:   "#EAB308",
  red:      "#EF4444",
  text:     "#F0EDE8",
  textMid:  "#A0A0A0",
  textDim:  "#606060",
};

const typeColor = {
  meal:    T.green,
  workout: T.orange,
  sleep:   T.purple,
  water:   T.blue,
  seeds:   T.teal,
  weight:  T.yellow,
  info:    T.textDim,
};

const typeLabel = {
  meal:    "Meal",
  workout: "Workout",
  sleep:   "Sleep",
  water:   "Water",
  seeds:   "Seeds",
  weight:  "Weight",
  info:    "Reminder",
};

// ─── HELPERS ──────────────────────────────────────────────────────────
function getDayType(date) {
  const d = date.getDay(); // 0=Sun,1=Mon,...,6=Sat
  if (d === 0) return "sunday";
  if (d === 6) return "saturday";
  return "weekday";
}

function getSchedule(dayType) {
  if (dayType === "saturday") return SATURDAY_SCHEDULE;
  if (dayType === "sunday")   return SUNDAY_SCHEDULE;
  return WEEKDAY_SCHEDULE;
}

function parseTime(timeStr, baseDate) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(":").map(Number);
  const d = new Date(baseDate);
  d.setHours(h, m, 0, 0);
  return d;
}

function formatTime(timeStr) {
  if (!timeStr) return "";
  const [h, m] = timeStr.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const hh = h % 12 || 12;
  return `${hh}:${m.toString().padStart(2,"0")} ${ampm}`;
}

function getItemStatus(item, now, logged) {
  if (logged[item.id]) return "done";
  if (!item.time) return "pending";
  const t = parseTime(item.time, now);
  if (item.type === "info") return now >= t ? "due" : "upcoming";
  if (now >= t) return "due";
  const diff = (t - now) / 60000;
  if (diff <= 30) return "soon";
  return "upcoming";
}

function getNextAction(schedule, now, logged) {
  const due = schedule.filter(i => i.type !== "info" && !logged[i.id] && i.time && parseTime(i.time, now) <= now);
  if (due.length) return { items: due, reason: "overdue" };
  const soon = schedule.filter(i => i.type !== "info" && !logged[i.id] && i.time && (parseTime(i.time, now) - now) / 60000 <= 45);
  if (soon.length) return { items: soon, reason: "coming_up" };
  const next = schedule.filter(i => i.type !== "info" && !logged[i.id] && i.time).sort((a,b) => parseTime(a.time,now)-parseTime(b.time,now));
  if (next.length) return { items: [next[0]], reason: "next" };
  const missing = schedule.filter(i => i.type !== "info" && !logged[i.id] && !i.time);
  if (missing.length) return { items: missing, reason: "missing" };
  return null;
}

function pct(logged, schedule) {
  const trackable = schedule.filter(i => i.type !== "info");
  const done = trackable.filter(i => logged[i.id]).length;
  return Math.round((done / trackable.length) * 100);
}

// ─── COMPONENTS ───────────────────────────────────────────────────────

function WaterTracker({ value, onChange }) {
  const glasses = 14; // 250ml each = 3.5L
  return (
    <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:8 }}>
      {Array.from({length: glasses}).map((_,i) => (
        <button key={i} onClick={() => onChange(i < value ? i : i+1)}
          style={{ width:32, height:32, borderRadius:8, border:"none", cursor:"pointer", fontSize:16,
            background: i < value ? T.blue : T.border,
            transition:"all 0.15s" }}>
          💧
        </button>
      ))}
      <span style={{ alignSelf:"center", fontSize:12, color: value >= 10 ? T.green : T.textMid, marginLeft:4 }}>
        {value * 250}ml / 3,500ml {value >= 10 ? "✓" : ""}
      </span>
    </div>
  );
}

function SleepLogger({ value, onChange }) {
  const opts = ["4","5","6","6.5","7","7.5","8","8.5","9"];
  return (
    <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:8 }}>
      {opts.map(h => (
        <button key={h} onClick={() => onChange(h)}
          style={{ padding:"5px 12px", borderRadius:8, border:`1px solid ${value===h ? T.purple : T.border}`,
            background: value===h ? T.purple : "transparent",
            color: value===h ? "#fff" : T.textMid, fontSize:13, cursor:"pointer" }}>
          {h}h
        </button>
      ))}
    </div>
  );
}

function WeightLogger({ value, onChange }) {
  const [inp, setInp] = useState(value || "");
  return (
    <div style={{ display:"flex", gap:8, marginTop:8, alignItems:"center" }}>
      <input type="number" value={inp} onChange={e => setInp(e.target.value)}
        placeholder="e.g. 78.5"
        style={{ background:T.border, border:`1px solid ${T.border}`, borderRadius:8, padding:"6px 12px",
          color:T.text, fontSize:14, width:100, outline:"none" }} />
      <span style={{ color:T.textMid, fontSize:13 }}>kg</span>
      <button onClick={() => { if(inp) onChange(inp); }}
        style={{ background:T.yellow, border:"none", borderRadius:8, padding:"6px 14px",
          color:"#000", fontWeight:700, fontSize:13, cursor:"pointer" }}>
        Save
      </button>
    </div>
  );
}

// ─── LINE CHART (SVG, no library) ─────────────────────────────────────
function LineChart({ points, color, unit, label, targetLine, yMin, yMax, higherIsBetter }) {
  const valid = points.filter(p => p.value !== null && !isNaN(p.value));
  if (valid.length === 0) {
    return (
      <div style={{ padding:"30px 10px", textAlign:"center", color:"#606060", fontSize:12 }}>
        No {label.toLowerCase()} data yet — log some days and sync.
      </div>
    );
  }

  const W = 300, H = 130, padL = 34, padR = 12, padT = 12, padB = 22;
  const vals = valid.map(p => p.value);
  const dataMin = Math.min(...vals, targetLine ?? Infinity);
  const dataMax = Math.max(...vals, targetLine ?? -Infinity);
  const lo = yMin !== undefined ? yMin : Math.floor(dataMin - (dataMax - dataMin || 1) * 0.15);
  const hi = yMax !== undefined ? yMax : Math.ceil(dataMax + (dataMax - dataMin || 1) * 0.15);
  const range = hi - lo || 1;

  const x = i => padL + (i / Math.max(1, valid.length - 1)) * (W - padL - padR);
  const y = v => padT + (1 - (v - lo) / range) * (H - padT - padB);

  const linePath = valid.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(" ");
  const areaPath = linePath + ` L ${x(valid.length-1).toFixed(1)} ${(H-padB).toFixed(1)} L ${x(0).toFixed(1)} ${(H-padB).toFixed(1)} Z`;

  const gridVals = [lo, lo + range/2, hi];
  const first = valid[0].value, last = valid[valid.length-1].value;
  const delta = last - first;
  const good = higherIsBetter ? delta >= 0 : delta <= 0;

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", marginBottom:6 }}>
        <span style={{ fontSize:20, fontWeight:800, color }}>{last}{unit}</span>
        {valid.length > 1 && (
          <span style={{ fontSize:12, fontWeight:700, color: good ? "#22C55E" : "#EAB308" }}>
            {delta > 0 ? "▲" : delta < 0 ? "▼" : "–"} {Math.abs(delta).toFixed(1)}{unit}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display:"block" }}>
        <defs>
          <linearGradient id={`grad-${label}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.25"/>
            <stop offset="100%" stopColor={color} stopOpacity="0"/>
          </linearGradient>
        </defs>
        {gridVals.map((gv, i) => (
          <g key={i}>
            <line x1={padL} y1={y(gv)} x2={W-padR} y2={y(gv)} stroke="#2A2A2A" strokeWidth="1"/>
            <text x={padL-6} y={y(gv)+3} textAnchor="end" fontSize="9" fill="#606060">{Math.round(gv)}</text>
          </g>
        ))}
        {targetLine !== undefined && targetLine >= lo && targetLine <= hi && (
          <g>
            <line x1={padL} y1={y(targetLine)} x2={W-padR} y2={y(targetLine)} stroke="#22C55E" strokeWidth="1" strokeDasharray="4 3"/>
            <text x={W-padR} y={y(targetLine)-3} textAnchor="end" fontSize="8" fill="#22C55E">target</text>
          </g>
        )}
        <path d={areaPath} fill={`url(#grad-${label})`}/>
        <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
        {valid.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r="2.5" fill={color}/>
        ))}
        {/* x labels: first, middle, last */}
        {[0, Math.floor((valid.length-1)/2), valid.length-1].filter((v,i,a)=>a.indexOf(v)===i).map(idx => (
          <text key={idx} x={x(idx)} y={H-6} textAnchor="middle" fontSize="8" fill="#606060">
            {valid[idx].date.slice(5)}
          </text>
        ))}
      </svg>
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────
export default function FitLog() {
  const [now, setNow]         = useState(new Date());
  const [tab, setTab]         = useState("today");
  const [dayType, setDayType] = useState(getDayType(new Date()));
  const [store, setStore]     = useState(loadStore);
  const [expandedId, setExpandedId] = useState(null);
  const [waterVal, setWaterVal]     = useState(0);
  const [sleepVal, setSleepVal]     = useState("");
  const [weightVal, setWeightVal]   = useState("");
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [scriptUrl, setScriptUrl]   = useState(loadScriptUrl);
  const [scriptInput, setScriptInput] = useState(loadScriptUrl);
  const [syncStatus, setSyncStatus] = useState("idle"); // idle | syncing | success | error
  const [syncMsg, setSyncMsg]       = useState("");
  const [chartData, setChartData]   = useState([]);
  const [chartStatus, setChartStatus] = useState("idle"); // idle | loading | success | error
  const [chartErr, setChartErr]     = useState("");

  const todayKey  = getTodayKey();
  const todayData = store[todayKey] || {};
  const schedule  = getSchedule(dayType);
  const logged    = todayData.logged || {};
  const progress  = pct(logged, schedule);
  const nextAction = getNextAction(schedule, now, logged);

  // tick clock every minute
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  // load water/sleep/weight from store on mount / day change
  useEffect(() => {
    setWaterVal(todayData.water || 0);
    setSleepVal(todayData.sleep || "");
    setWeightVal(todayData.weight || "");
  }, [todayKey, dayType]);

  const saveDay = useCallback((patch) => {
    setStore(prev => {
      const next = { ...prev, [todayKey]: { ...(prev[todayKey] || {}), ...patch } };
      saveStore(next);
      return next;
    });
  }, [todayKey]);

  const handleSync = useCallback(async () => {
    setSyncStatus("syncing");
    setSyncMsg("");
    try {
      const currentData = loadStore()[todayKey] || {};
      await syncToSheets(scriptUrl, currentData, dayType, schedule);
      setSyncStatus("success");
      setSyncMsg("Synced to Google Sheets!");
      setTimeout(() => setSyncStatus("idle"), 3000);
    } catch (err) {
      setSyncStatus("error");
      setSyncMsg(err.message || "Sync failed. Check your Script URL.");
      setTimeout(() => setSyncStatus("idle"), 4000);
    }
  }, [scriptUrl, dayType, schedule, todayKey]);

  const handleSaveUrl = () => {
    saveScriptUrl(scriptInput);
    setScriptUrl(scriptInput);
    setSyncMsg("Script URL saved!");
    setTimeout(() => setSyncMsg(""), 2000);
  };

  const handleFetchCharts = useCallback(async () => {
    setChartStatus("loading");
    setChartErr("");
    try {
      const rows = await fetchFromSheets(scriptUrl);
      // normalise + keep only rows with a date; parse numbers
      const cleaned = rows
        .filter(r => r.date)
        .map(r => ({
          date: String(r.date).slice(0, 10),
          weight: parseFloat(r.weight) || null,
          sleep: parseFloat(r.sleep) || null,
          progress: parseInt(String(r.progress).replace("%", "")) || 0,
        }));
      setChartData(cleaned);
      setChartStatus("success");
    } catch (err) {
      setChartStatus("error");
      setChartErr(err.message || "Could not load data.");
    }
  }, [scriptUrl]);

  // auto-load charts when switching to the tab (if URL set and not loaded yet)
  useEffect(() => {
    if (tab === "charts" && scriptUrl && chartStatus === "idle") {
      handleFetchCharts();
    }
  }, [tab, scriptUrl, chartStatus, handleFetchCharts]);

  const toggleLog = (id) => {
    const newLogged = { ...logged, [id]: logged[id] ? null : new Date().toISOString() };
    // remove nulls
    Object.keys(newLogged).forEach(k => { if (!newLogged[k]) delete newLogged[k]; });
    saveDay({ logged: newLogged });
  };

  const handleWater = (v) => {
    setWaterVal(v);
    saveDay({ water: v });
    if (v > 0 && !logged["water"]) {
      const newLogged = { ...logged, water: new Date().toISOString() };
      saveDay({ logged: newLogged, water: v });
    }
  };

  const handleSleep = (v) => {
    setSleepVal(v);
    saveDay({ sleep: v });
  };

  const handleWeight = (v) => {
    setWeightVal(v);
    saveDay({ weight: v });
  };

  // history: last 14 days with data
  const history = Object.keys(store).sort().reverse().slice(0, 14).map(k => ({
    date: k, data: store[k]
  }));

  const dayTypeLabel = { weekday:"Weekday", saturday:"Saturday", sunday:"Sunday" };
  const dayTypeColor = { weekday:T.green, saturday:T.teal, sunday:T.purple };

  const hours = now.getHours();
  const mins  = now.getMinutes();
  const timeStr = `${hours % 12 || 12}:${mins.toString().padStart(2,"0")} ${hours >= 12 ? "PM" : "AM"}`;

  const weekdays = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const dayName  = weekdays[now.getDay()];

  // progress ring
  const r = 28, circ = 2 * Math.PI * r;
  const dash = circ * (1 - progress / 100);

  return (
    <div style={{ fontFamily:"'Inter',-apple-system,sans-serif", background:T.bg, minHeight:"100vh", color:T.text, maxWidth:480, margin:"0 auto" }}>

      {/* ── HEADER ── */}
      <div style={{ background:T.surface, borderBottom:`1px solid ${T.border}`, padding:"16px 20px 0", position:"sticky", top:0, zIndex:100 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
          <div>
            <div style={{ fontSize:11, color:T.textDim, letterSpacing:"0.12em", textTransform:"uppercase" }}>
              {dayName} · {now.toLocaleDateString("en-GB",{day:"numeric",month:"short"})}
            </div>
            <div style={{ fontSize:22, fontWeight:800, letterSpacing:"-0.5px", lineHeight:1.1 }}>
              FitLog <span style={{ color:T.orange }}>·</span>
            </div>
          </div>

          {/* progress ring + time */}
          <div style={{ display:"flex", alignItems:"center", gap:16 }}>
            <div style={{ textAlign:"right" }}>
              <div style={{ fontSize:22, fontWeight:700, fontVariantNumeric:"tabular-nums", letterSpacing:"-1px" }}>{timeStr}</div>
              <button onClick={() => setShowDayPicker(!showDayPicker)}
                style={{ background:"none", border:`1px solid ${dayTypeColor[dayType]}`, borderRadius:6,
                  padding:"2px 8px", color:dayTypeColor[dayType], fontSize:11, fontWeight:700, cursor:"pointer" }}>
                {dayTypeLabel[dayType]} ▾
              </button>
            </div>
            <svg width={70} height={70} style={{ flexShrink:0 }}>
              <circle cx={35} cy={35} r={r} fill="none" stroke={T.border} strokeWidth={5}/>
              <circle cx={35} cy={35} r={r} fill="none" stroke={T.orange} strokeWidth={5}
                strokeDasharray={circ} strokeDashoffset={dash}
                strokeLinecap="round" transform="rotate(-90 35 35)"
                style={{ transition:"stroke-dashoffset 0.4s" }}/>
              <text x={35} y={40} textAnchor="middle" fill={T.text} fontSize={14} fontWeight={700}>{progress}%</text>
            </svg>
          </div>
        </div>

        {/* day type picker */}
        {showDayPicker && (
          <div style={{ display:"flex", gap:6, paddingBottom:12 }}>
            {["weekday","saturday","sunday"].map(dt => (
              <button key={dt} onClick={() => { setDayType(dt); setShowDayPicker(false); }}
                style={{ flex:1, padding:"7px 0", borderRadius:8, border:`1px solid ${dayType===dt ? dayTypeColor[dt] : T.border}`,
                  background: dayType===dt ? dayTypeColor[dt]+"22" : "transparent",
                  color: dayType===dt ? dayTypeColor[dt] : T.textMid, fontSize:12, fontWeight:700, cursor:"pointer" }}>
                {dayTypeLabel[dt]}
              </button>
            ))}
          </div>
        )}

        {/* tabs */}
        <div style={{ display:"flex", borderBottom:`1px solid ${T.border}` }}>
          {[["today","Today"],["log","Log"],["charts","Charts"],["history","History"],["settings","⚙️"]].map(([id,lbl]) => (
            <button key={id} onClick={() => setTab(id)}
              style={{ flex:1, background:"none", border:"none", padding:"9px 0",
                color: tab===id ? T.orange : T.textDim,
                fontWeight: tab===id ? 700 : 400, fontSize:13, cursor:"pointer",
                borderBottom: tab===id ? `2px solid ${T.orange}` : "2px solid transparent",
                marginBottom:-1 }}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding:"16px 16px 80px" }}>

        {/* ══ TODAY TAB ══════════════════════════════════════════ */}
        {tab === "today" && (
          <div>
            {/* NEXT ACTION BANNER */}
            {nextAction ? (
              <div style={{ background: nextAction.reason==="overdue" ? T.red+"22" : T.orange+"18",
                border:`1px solid ${nextAction.reason==="overdue" ? T.red : T.orange}`,
                borderRadius:14, padding:"14px 16px", marginBottom:16 }}>
                <div style={{ fontSize:11, fontWeight:700, color: nextAction.reason==="overdue" ? T.red : T.orange,
                  letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:6 }}>
                  {nextAction.reason==="overdue" ? "⚠ Overdue" : nextAction.reason==="coming_up" ? "⏰ Coming up" : nextAction.reason==="missing" ? "📋 Still to log" : "▶ Up next"}
                </div>
                {nextAction.items.map(item => (
                  <div key={item.id} style={{ display:"flex", alignItems:"center", gap:10, marginBottom:4 }}>
                    <span style={{ fontSize:20 }}>{item.emoji}</span>
                    <div>
                      <div style={{ fontSize:14, fontWeight:700, color:T.text }}>{item.label}</div>
                      {item.time && <div style={{ fontSize:12, color:T.textMid }}>{formatTime(item.time)}{item.detail ? " · " + item.detail : ""}</div>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ background:T.green+"18", border:`1px solid ${T.green}`, borderRadius:14, padding:"14px 16px", marginBottom:16 }}>
                <div style={{ fontSize:15, fontWeight:700, color:T.green }}>✅ All done for today!</div>
                <div style={{ fontSize:13, color:T.textMid, marginTop:3 }}>Brilliant. Rest up and let the work happen overnight.</div>
              </div>
            )}

            {/* SCHEDULE LIST */}
            <div style={{ fontSize:11, fontWeight:700, color:T.textDim, letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:10 }}>
              {dayTypeLabel[dayType]} Schedule
            </div>
            {schedule.map(item => {
              const status = getItemStatus(item, now, logged);
              const done   = !!logged[item.id];
              const col    = typeColor[item.type] || T.textDim;
              const expanded = expandedId === item.id;

              // special items with sub-components
              const isWater  = item.id === "water";
              const isSleep  = item.type === "sleep" && item.id !== "soak_seeds";
              const isWeight = item.id === "weight";

              return (
                <div key={item.id} style={{
                  background: done ? T.surface : status==="due" ? T.card : T.card,
                  border:`1px solid ${done ? col+"44" : status==="due" ? col+"66" : T.border}`,
                  borderLeft: `3px solid ${done ? col : status==="due"||status==="soon" ? col : T.border}`,
                  borderRadius:12, marginBottom:8, overflow:"hidden",
                  opacity: item.type==="info" ? 0.6 : 1,
                  transition:"all 0.2s"
                }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, padding:"11px 14px",
                    cursor: item.type!=="info" ? "pointer" : "default" }}
                    onClick={() => item.type!=="info" && (isWater||isSleep&&item.id!=="sleep"||isWeight ? setExpandedId(expanded?null:item.id) : toggleLog(item.id))}>

                    {/* check circle */}
                    {item.type !== "info" && (
                      <div style={{ width:22, height:22, borderRadius:"50%", flexShrink:0,
                        background: done ? col : "transparent",
                        border:`2px solid ${done ? col : T.border}`,
                        display:"flex", alignItems:"center", justifyContent:"center" }}>
                        {done && <span style={{ fontSize:11, color:"#fff" }}>✓</span>}
                      </div>
                    )}
                    {item.type === "info" && <div style={{ width:22, height:22, flexShrink:0 }} />}

                    <span style={{ fontSize:18, flexShrink:0 }}>{item.emoji}</span>

                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <span style={{ fontSize:13, fontWeight: done?400:600, color: done?T.textMid:T.text,
                          textDecoration: done?"line-through":"none" }}>{item.label}</span>
                        {status==="due" && !done && <span style={{ fontSize:9, background:col, color:"#fff", borderRadius:4, padding:"1px 5px", fontWeight:800 }}>NOW</span>}
                        {status==="soon" && !done && <span style={{ fontSize:9, background:col+"33", color:col, borderRadius:4, padding:"1px 5px", fontWeight:800 }}>SOON</span>}
                      </div>
                      <div style={{ fontSize:11, color:T.textDim, marginTop:1 }}>
                        {item.time ? formatTime(item.time) : ""}
                        {item.detail ? (item.time ? " · " : "") + item.detail : ""}
                      </div>
                    </div>

                    {item.time && item.type !== "info" && (
                      <span style={{ fontSize:10, color: typeColor[item.type], fontWeight:700,
                        background: typeColor[item.type]+"18", borderRadius:6, padding:"2px 7px" }}>
                        {typeLabel[item.type]}
                      </span>
                    )}
                  </div>

                  {/* EXPANDED SECTIONS */}
                  {expanded && isWater && (
                    <div style={{ padding:"0 14px 14px" }}>
                      <WaterTracker value={waterVal} onChange={handleWater} />
                    </div>
                  )}
                  {expanded && item.type==="sleep" && (
                    <div style={{ padding:"0 14px 14px" }}>
                      <div style={{ fontSize:12, color:T.textMid, marginBottom:4 }}>How many hours did you sleep?</div>
                      <SleepLogger value={sleepVal} onChange={(v) => { handleSleep(v); toggleLog(item.id); }} />
                      {sleepVal && <div style={{ fontSize:12, color: parseFloat(sleepVal)>=7?T.green:T.yellow, marginTop:8 }}>
                        {parseFloat(sleepVal)>=8?"💚 Great sleep!":parseFloat(sleepVal)>=7?"✅ Good enough":parseFloat(sleepVal)>=6?"⚠️ Slightly short — try to make up tonight":"🔴 Too little — protect tomorrow's sleep"}
                      </div>}
                    </div>
                  )}
                  {expanded && isWeight && (
                    <div style={{ padding:"0 14px 14px" }}>
                      <WeightLogger value={weightVal} onChange={(v) => { handleWeight(v); toggleLog(item.id); }} />
                    </div>
                  )}
                </div>
              );
            })}

            {/* WATER CARD (always visible) */}
            <div style={{ background:T.card, border:`1px solid ${waterVal>=10?T.blue+"66":T.border}`, borderLeft:`3px solid ${T.blue}`, borderRadius:12, padding:"12px 14px", marginTop:4 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                <span style={{ fontSize:18 }}>💧</span>
                <span style={{ fontSize:13, fontWeight:600 }}>Water Intake</span>
                <span style={{ fontSize:10, color:T.blue, background:T.blue+"18", borderRadius:6, padding:"2px 7px", fontWeight:700 }}>Water</span>
              </div>
              <WaterTracker value={waterVal} onChange={handleWater} />
            </div>
          </div>
        )}

        {/* ══ LOG TAB ════════════════════════════════════════════ */}
        {tab === "log" && (
          <div>
            <div style={{ fontSize:11, fontWeight:700, color:T.textDim, letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:12 }}>
              Log for today
            </div>

            {/* SLEEP */}
            <div style={{ background:T.card, border:`1px solid ${T.purple}44`, borderRadius:14, padding:"14px", marginBottom:12 }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.purple, marginBottom:8 }}>🛏️ Sleep last night</div>
              <SleepLogger value={sleepVal} onChange={v => { handleSleep(v); saveDay({ sleep:v }); }} />
              {sleepVal && <div style={{ fontSize:12, color: parseFloat(sleepVal)>=7?T.green:T.yellow, marginTop:8 }}>
                {parseFloat(sleepVal)>=8?"💚 Excellent — full recovery":parseFloat(sleepVal)>=7?"✅ Good — you hit the target":parseFloat(sleepVal)>=6?"⚠️ A bit short today":"🔴 Too little — prioritise sleep tonight"}
              </div>}
            </div>

            {/* WATER */}
            <div style={{ background:T.card, border:`1px solid ${T.blue}44`, borderRadius:14, padding:"14px", marginBottom:12 }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.blue, marginBottom:8 }}>💧 Water — tap to fill</div>
              <WaterTracker value={waterVal} onChange={handleWater} />
            </div>

            {/* WEIGHT */}
            <div style={{ background:T.card, border:`1px solid ${T.yellow}44`, borderRadius:14, padding:"14px", marginBottom:12 }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.yellow, marginBottom:4 }}>⚖️ Body weight</div>
              <div style={{ fontSize:11, color:T.textDim, marginBottom:6 }}>Log on Monday mornings — after bathroom, before eating</div>
              <WeightLogger value={weightVal} onChange={handleWeight} />
              {weightVal && <div style={{ fontSize:12, color:T.textMid, marginTop:8 }}>
                Logged: {weightVal} kg · 
                <span style={{ color: parseFloat(weightVal)<79 ? T.green : T.yellow }}>
                  {parseFloat(weightVal)<72?" 🎯 Target achieved!":parseFloat(weightVal)<76?" 💪 Great progress":parseFloat(weightVal)<79?" 📉 Getting there":" 💪 Keep going"}
                </span>
              </div>}
            </div>

            {/* NOTES */}
            <div style={{ background:T.card, border:`1px solid ${T.border}`, borderRadius:14, padding:"14px", marginBottom:12 }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.textMid, marginBottom:8 }}>📝 Notes for today</div>
              <textarea
                value={todayData.notes || ""}
                onChange={e => saveDay({ notes: e.target.value })}
                placeholder="How did today go? Any notes on meals, workout, energy..."
                style={{ width:"100%", background:T.border, border:"none", borderRadius:8, padding:"10px",
                  color:T.text, fontSize:13, resize:"vertical", minHeight:80, outline:"none",
                  fontFamily:"inherit", boxSizing:"border-box" }}
              />
            </div>

            {/* TODAY SUMMARY */}
            <div style={{ background:T.surface, border:`1px solid ${T.border}`, borderRadius:14, padding:"14px" }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.textMid, marginBottom:10 }}>Today's summary</div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                {[
                  { label:"Meals logged", val: schedule.filter(i=>i.type==="meal"&&logged[i.id]).length + "/" + schedule.filter(i=>i.type==="meal").length, color:T.green },
                  { label:"Workout", val: schedule.filter(i=>i.type==="workout"&&logged[i.id]).length>0?"Done ✓":"Pending", color: schedule.filter(i=>i.type==="workout"&&logged[i.id]).length>0?T.green:T.yellow },
                  { label:"Water", val: waterVal*250+"ml", color: waterVal>=10?T.green:T.blue },
                  { label:"Sleep", val: sleepVal ? sleepVal+"h" : "—", color: sleepVal&&parseFloat(sleepVal)>=7?T.green:T.purple },
                  { label:"Seeds", val: logged["seeds"]||logged["soak_seeds"] ? "Done ✓" : "Pending", color: logged["seeds"]?T.teal:T.textDim },
                  { label:"Weight", val: weightVal ? weightVal+" kg" : "—", color: weightVal?T.yellow:T.textDim },
                ].map(s => (
                  <div key={s.label} style={{ background:T.card, borderRadius:10, padding:"10px 12px" }}>
                    <div style={{ fontSize:10, color:T.textDim, marginBottom:2 }}>{s.label}</div>
                    <div style={{ fontSize:15, fontWeight:700, color:s.color }}>{s.val}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ══ HISTORY TAB ════════════════════════════════════════ */}
        {tab === "history" && (
          <div>
            <div style={{ fontSize:11, fontWeight:700, color:T.textDim, letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:12 }}>
              Last 14 days
            </div>
            {history.length === 0 && (
              <div style={{ textAlign:"center", padding:"60px 20px", color:T.textDim }}>
                <div style={{ fontSize:40, marginBottom:12 }}>📊</div>
                <div style={{ fontSize:14 }}>No history yet. Start logging today!</div>
              </div>
            )}
            {history.map(({ date, data }) => {
              const dt  = new Date(date + "T12:00:00");
              const dType = getDayType(dt);
              const sch   = getSchedule(dType);
              const lg    = data.logged || {};
              const p     = pct(lg, sch);
              const meals = sch.filter(i=>i.type==="meal"&&lg[i.id]).length;
              const totalMeals = sch.filter(i=>i.type==="meal").length;
              const workout = sch.some(i=>i.type==="workout"&&lg[i.id]);
              const d = new Date(date + "T00:00:00");
              const label = d.toLocaleDateString("en-GB", { weekday:"short", day:"numeric", month:"short" });

              return (
                <div key={date} style={{ background:T.card, border:`1px solid ${T.border}`, borderRadius:14, padding:"14px", marginBottom:10 }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:8 }}>
                    <div>
                      <div style={{ fontSize:14, fontWeight:700 }}>{label}</div>
                      <div style={{ fontSize:11, color: dayTypeColor[dType] }}>{dayTypeLabel[dType]}</div>
                    </div>
                    <div style={{ textAlign:"right" }}>
                      <div style={{ fontSize:22, fontWeight:800, color: p>=80?T.green:p>=50?T.yellow:T.red }}>{p}%</div>
                      <div style={{ fontSize:10, color:T.textDim }}>complete</div>
                    </div>
                  </div>

                  {/* mini progress bar */}
                  <div style={{ background:T.border, borderRadius:4, height:4, marginBottom:10 }}>
                    <div style={{ background: p>=80?T.green:p>=50?T.yellow:T.red, borderRadius:4, height:4, width:p+"%", transition:"width 0.4s" }} />
                  </div>

                  <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:6 }}>
                    {[
                      { label:"Meals", val:`${meals}/${totalMeals}`, color:T.green },
                      { label:"Workout", val:workout?"✓":"–", color:workout?T.orange:T.textDim },
                      { label:"Sleep", val:data.sleep?data.sleep+"h":"–", color:data.sleep&&parseFloat(data.sleep)>=7?T.green:T.purple },
                      { label:"Water", val:data.water?(data.water*250)+"ml":"–", color:data.water>=10?T.blue:T.textDim },
                      { label:"Seeds", val:lg["seeds"]||lg["soak_seeds"]?"✓":"–", color:lg["seeds"]?T.teal:T.textDim },
                      { label:"Weight", val:data.weight?data.weight+"kg":"–", color:data.weight?T.yellow:T.textDim },
                    ].map(s => (
                      <div key={s.label} style={{ background:T.surface, borderRadius:8, padding:"7px 9px" }}>
                        <div style={{ fontSize:9, color:T.textDim, marginBottom:1 }}>{s.label}</div>
                        <div style={{ fontSize:13, fontWeight:700, color:s.color }}>{s.val}</div>
                      </div>
                    ))}
                  </div>

                  {data.notes && (
                    <div style={{ marginTop:8, fontSize:12, color:T.textMid, fontStyle:"italic",
                      borderTop:`1px solid ${T.border}`, paddingTop:8 }}>
                      "{data.notes.slice(0, 120)}{data.notes.length>120?"…":""}"
                    </div>
                  )}
                </div>
              );
            })}

            {/* Weight trend */}
            {history.filter(h=>h.data.weight).length > 1 && (
              <div style={{ background:T.card, border:`1px solid ${T.yellow}33`, borderRadius:14, padding:"14px", marginTop:4 }}>
                <div style={{ fontSize:12, fontWeight:700, color:T.yellow, marginBottom:10 }}>⚖️ Weight trend</div>
                <div style={{ display:"flex", gap:8, overflowX:"auto" }}>
                  {history.filter(h=>h.data.weight).reverse().map(h => {
                    const maxW = 85, minW = 68;
                    const pct = 1 - (parseFloat(h.data.weight) - minW) / (maxW - minW);
                    const barH = Math.max(4, Math.round(pct * 60));
                    const d = new Date(h.date+"T00:00:00");
                    return (
                      <div key={h.date} style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:4, flexShrink:0 }}>
                        <div style={{ fontSize:10, color:T.yellow, fontWeight:700 }}>{h.data.weight}</div>
                        <div style={{ width:28, height:60, background:T.border, borderRadius:4, display:"flex", alignItems:"flex-end" }}>
                          <div style={{ width:"100%", height:barH, background:parseFloat(h.data.weight)<74?T.green:T.yellow, borderRadius:4, transition:"height 0.3s" }} />
                        </div>
                        <div style={{ fontSize:9, color:T.textDim }}>{d.toLocaleDateString("en-GB",{day:"numeric",month:"short"}).slice(0,6)}</div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ fontSize:11, color:T.textDim, marginTop:8 }}>Target: 72–74 kg · Current: {history.find(h=>h.data.weight)?.data.weight || "—"} kg</div>
              </div>
            )}
          </div>
        )}

        {/* ══ CHARTS TAB ═════════════════════════════════════════ */}
        {tab === "charts" && (
          <div>
            {!scriptUrl ? (
              <div style={{ background:T.card, border:`1px solid ${T.orange}44`, borderRadius:14, padding:"20px", textAlign:"center" }}>
                <div style={{ fontSize:34, marginBottom:10 }}>📈</div>
                <div style={{ fontSize:15, fontWeight:700, marginBottom:6 }}>Connect Google Sheets first</div>
                <div style={{ fontSize:13, color:T.textMid, marginBottom:14, lineHeight:1.6 }}>
                  Charts pull your history from your Google Sheet. Set up the connection in Settings, sync a few days, then come back here.
                </div>
                <button onClick={() => setTab("settings")}
                  style={{ background:T.orange, border:"none", borderRadius:8, padding:"9px 18px",
                    color:"#fff", fontWeight:700, fontSize:13, cursor:"pointer" }}>
                  Go to Settings →
                </button>
              </div>
            ) : (
              <div>
                {/* header + refresh */}
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:14 }}>
                  <div style={{ fontSize:11, fontWeight:700, color:T.textDim, letterSpacing:"0.1em", textTransform:"uppercase" }}>
                    From your Google Sheet
                  </div>
                  <button onClick={handleFetchCharts} disabled={chartStatus==="loading"}
                    style={{ background: chartStatus==="loading" ? T.border : T.card,
                      border:`1px solid ${T.border}`, borderRadius:8, padding:"5px 12px",
                      color: chartStatus==="loading" ? T.textDim : T.text, fontSize:12, fontWeight:600,
                      cursor: chartStatus==="loading" ? "default" : "pointer" }}>
                    {chartStatus==="loading" ? "Loading…" : "↻ Refresh"}
                  </button>
                </div>

                {chartStatus==="error" && (
                  <div style={{ background:T.red+"22", border:`1px solid ${T.red}`, borderRadius:12, padding:"12px 14px", marginBottom:14 }}>
                    <div style={{ fontSize:13, fontWeight:700, color:T.red, marginBottom:3 }}>❌ Couldn't load data</div>
                    <div style={{ fontSize:12, color:T.red }}>{chartErr}</div>
                    <div style={{ fontSize:11, color:T.textMid, marginTop:6 }}>
                      Make sure you updated the doGet function in Apps Script and redeployed a New version.
                    </div>
                  </div>
                )}

                {chartStatus==="loading" && (
                  <div style={{ textAlign:"center", padding:"50px 0", color:T.textDim }}>
                    <div style={{ fontSize:28, marginBottom:10 }}>⏳</div>
                    <div style={{ fontSize:13 }}>Fetching your data…</div>
                  </div>
                )}

                {chartStatus==="success" && chartData.length === 0 && (
                  <div style={{ textAlign:"center", padding:"50px 0", color:T.textDim }}>
                    <div style={{ fontSize:28, marginBottom:10 }}>📊</div>
                    <div style={{ fontSize:13 }}>No rows in your sheet yet.<br/>Sync a day from the Settings tab first.</div>
                  </div>
                )}

                {chartStatus==="success" && chartData.length > 0 && (
                  <div>
                    <div style={{ fontSize:11, color:T.textDim, marginBottom:14 }}>
                      {chartData.length} day{chartData.length>1?"s":""} of data
                    </div>

                    {/* WEIGHT CHART */}
                    <div style={{ background:T.card, border:`1px solid ${T.yellow}33`, borderRadius:14, padding:"14px", marginBottom:12 }}>
                      <div style={{ fontSize:13, fontWeight:700, color:T.yellow, marginBottom:10 }}>⚖️ Weight over time</div>
                      <LineChart
                        points={chartData.map(d => ({ date:d.date, value:d.weight }))}
                        color={T.yellow} unit="kg" label="Weight"
                        targetLine={73} higherIsBetter={false}
                      />
                      <div style={{ fontSize:11, color:T.textDim, marginTop:8 }}>Target zone: 72–74 kg (dashed line)</div>
                    </div>

                    {/* PROGRESS CHART */}
                    <div style={{ background:T.card, border:`1px solid ${T.orange}33`, borderRadius:14, padding:"14px", marginBottom:12 }}>
                      <div style={{ fontSize:13, fontWeight:700, color:T.orange, marginBottom:10 }}>🎯 Daily completion %</div>
                      <LineChart
                        points={chartData.map(d => ({ date:d.date, value:d.progress }))}
                        color={T.orange} unit="%" label="Progress"
                        yMin={0} yMax={100} higherIsBetter={true}
                      />
                      <div style={{ fontSize:11, color:T.textDim, marginTop:8 }}>
                        Avg: {Math.round(chartData.reduce((s,d)=>s+d.progress,0)/chartData.length)}% · aim for 70%+ consistently
                      </div>
                    </div>

                    {/* SLEEP CHART */}
                    <div style={{ background:T.card, border:`1px solid ${T.purple}33`, borderRadius:14, padding:"14px", marginBottom:12 }}>
                      <div style={{ fontSize:13, fontWeight:700, color:T.purple, marginBottom:10 }}>🛏️ Sleep hours trend</div>
                      <LineChart
                        points={chartData.map(d => ({ date:d.date, value:d.sleep }))}
                        color={T.purple} unit="h" label="Sleep"
                        targetLine={7.5} yMin={4} yMax={10} higherIsBetter={true}
                      />
                      <div style={{ fontSize:11, color:T.textDim, marginTop:8 }}>Target: 7.5+ hrs (dashed line)</div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ══ SETTINGS TAB ═══════════════════════════════════════ */}
        {tab === "settings" && (
          <div>
            {/* GOOGLE SHEETS SYNC */}
            <div style={{ background:T.card, border:`1px solid ${T.green}44`, borderRadius:14, padding:"16px", marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:700, color:T.green, marginBottom:4 }}>📊 Google Sheets Sync</div>
              <div style={{ fontSize:12, color:T.textMid, marginBottom:12, lineHeight:1.6 }}>
                Paste your Google Apps Script Web App URL below. Each sync sends today's full log as a new row in your Google Sheet.
              </div>

              <div style={{ fontSize:11, fontWeight:700, color:T.textDim, marginBottom:6 }}>Apps Script URL</div>
              <input
                value={scriptInput}
                onChange={e => setScriptInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/..."
                style={{ width:"100%", background:T.border, border:`1px solid ${scriptUrl ? T.green+"66" : T.border}`,
                  borderRadius:8, padding:"10px 12px", color:T.text, fontSize:12,
                  outline:"none", fontFamily:"monospace", boxSizing:"border-box", marginBottom:10 }}
              />
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={handleSaveUrl}
                  style={{ background:T.green, border:"none", borderRadius:8, padding:"8px 16px",
                    color:"#fff", fontWeight:700, fontSize:13, cursor:"pointer", flex:1 }}>
                  Save URL
                </button>
                <button onClick={handleSync} disabled={syncStatus==="syncing" || !scriptUrl}
                  style={{ background: !scriptUrl ? T.border : syncStatus==="syncing" ? T.orange+"88" : T.orange,
                    border:"none", borderRadius:8, padding:"8px 16px",
                    color: !scriptUrl ? T.textDim : "#fff", fontWeight:700, fontSize:13,
                    cursor: !scriptUrl ? "not-allowed" : "pointer", flex:1 }}>
                  {syncStatus==="syncing" ? "Syncing…" : "Sync Today →"}
                </button>
              </div>

              {syncMsg && (
                <div style={{ marginTop:10, padding:"8px 12px", borderRadius:8, fontSize:12, fontWeight:600,
                  background: syncStatus==="success" ? T.green+"22" : syncStatus==="error" ? T.red+"22" : T.orange+"22",
                  color: syncStatus==="success" ? T.green : syncStatus==="error" ? T.red : T.orange }}>
                  {syncStatus==="success" ? "✅ " : syncStatus==="error" ? "❌ " : "ℹ️ "}{syncMsg}
                </div>
              )}

              {scriptUrl && (
                <div style={{ marginTop:10, fontSize:11, color:T.textDim, wordBreak:"break-all" }}>
                  Active: {scriptUrl.slice(0,50)}…
                </div>
              )}
            </div>

            {/* HOW TO SETUP */}
            <div style={{ background:T.card, border:`1px solid ${T.border}`, borderRadius:14, padding:"16px", marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:700, color:T.text, marginBottom:10 }}>🛠 How to set up Google Sheets</div>
              {[
                ["1", "Create a Google Sheet", "Go to sheets.google.com → new sheet. Row 1 headers: Date, Day Type, Meals Done, Workout, Sleep (hrs), Water (ml), Weight (kg), Seeds, Progress %, Notes"],
                ["2", "Open Apps Script", "In your sheet: Extensions → Apps Script → delete all existing code"],
                ["3", "Paste the script", "Copy the doPost script from your setup guide and paste it in. Save (Ctrl+S)."],
                ["4", "Deploy as Web App", "Click Deploy → New deployment → Type: Web App → Execute as: Me → Anyone can access → Deploy"],
                ["5", "Copy the URL", "Copy the Web App URL shown after deploying. Paste it in the field above and Save."],
                ["6", "Test it", "Tap 'Sync Today →' — a new row should appear in your sheet within seconds."],
              ].map(([num, title, detail]) => (
                <div key={num} style={{ display:"flex", gap:12, marginBottom:12 }}>
                  <div style={{ width:24, height:24, borderRadius:"50%", background:T.orange, flexShrink:0,
                    display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, color:"#fff" }}>
                    {num}
                  </div>
                  <div>
                    <div style={{ fontSize:13, fontWeight:700, color:T.text, marginBottom:2 }}>{title}</div>
                    <div style={{ fontSize:11, color:T.textMid, lineHeight:1.5 }}>{detail}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* DATA INFO */}
            <div style={{ background:T.card, border:`1px solid ${T.border}`, borderRadius:14, padding:"14px", marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:700, color:T.text, marginBottom:8 }}>💾 About your data</div>
              <div style={{ fontSize:12, color:T.textMid, lineHeight:1.7 }}>
                <b style={{ color:T.text }}>Local storage</b> — all data saves automatically in your browser as you log. Works offline. Stays on this device/browser only.
                <br/><br/>
                <b style={{ color:T.text }}>Google Sheets</b> — tap "Sync Today →" at the end of each day to send that day's summary to your sheet. Your sheet works as a permanent cross-device record.
                <br/><br/>
                <b style={{ color:T.text }}>Best practice</b> — sync once per day before midnight, after you've logged everything.
              </div>
            </div>

            {/* CLEAR DATA */}
            <div style={{ background:T.card, border:`1px solid ${T.red}33`, borderRadius:14, padding:"14px" }}>
              <div style={{ fontSize:13, fontWeight:700, color:T.red, marginBottom:6 }}>🗑 Clear local data</div>
              <div style={{ fontSize:12, color:T.textMid, marginBottom:10 }}>
                This only clears data on this device. Your Google Sheet data is unaffected.
              </div>
              <button onClick={() => {
                if (window.confirm("Clear all local log data? This cannot be undone.")) {
                  localStorage.removeItem("fitlog_data_v1");
                  setStore({});
                }
              }} style={{ background:"none", border:`1px solid ${T.red}`, borderRadius:8, padding:"7px 16px",
                color:T.red, fontSize:13, fontWeight:600, cursor:"pointer" }}>
                Clear local history
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── BOTTOM NAV (mobile) ── */}
      <div style={{ position:"fixed", bottom:0, left:"50%", transform:"translateX(-50%)", width:"100%", maxWidth:480,
        background:T.surface, borderTop:`1px solid ${T.border}`, display:"flex", zIndex:100 }}>
        {[["today","📋","Today"],["log","✏️","Log"],["charts","📈","Charts"],["history","📊","History"],["settings","⚙️","Set"]].map(([id,ic,lbl]) => (
          <button key={id} onClick={() => setTab(id)} style={{ flex:1, background:"none", border:"none",
            padding:"10px 0 14px", cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
            <span style={{ fontSize:18 }}>{ic}</span>
            <span style={{ fontSize:10, color: tab===id ? T.orange : T.textDim, fontWeight: tab===id?700:400 }}>{lbl}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

