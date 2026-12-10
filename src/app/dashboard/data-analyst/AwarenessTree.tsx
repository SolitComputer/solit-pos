"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, Users, Store, Globe, ChevronRight, Tag } from "lucide-react";

type Source = "marketing" | "konten";

interface BreakdownRow {
  source: Source;
  merk?: string | null;
  brand: string;
  platform: string;
  account: string;
  total: number;
  content_type?: string;
  likes?: number;
  comments?: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  views?: number;
}

interface AccountNode {
  name: string;
  total: number;
  likes: number;
  comments: number;
  reposts: number;
  shares: number;
  saves: number;
  views: number;
}

interface ContentTypeNode {
  name: string;
  total: number;
  accounts: AccountNode[];
}

interface TreeChildNode {
  name: string;
  total: number;
  contentTypes: ContentTypeNode[];
}

interface TreeNode {
  name: string;
  total: number;
  children: TreeChildNode[];
}

function buildTree(
  rows: BreakdownRow[],
  rootKey: "brand" | "platform",
  childKey: "brand" | "platform",
): TreeNode[] {
  type Acc = { total: number; likes: number; comments: number; reposts: number; shares: number; saves: number; views: number };
  const map = new Map<string, Map<string, Map<string, Map<string, Acc>>>>();

  for (const r of rows) {
    const root = r[rootKey];
    const child = r[childKey];
    const ct = r.content_type ?? "Lainnya";

    if (!map.has(root)) map.set(root, new Map());
    const childMap = map.get(root)!;
    if (!childMap.has(child)) childMap.set(child, new Map());
    const ctMap = childMap.get(child)!;
    if (!ctMap.has(ct)) ctMap.set(ct, new Map());
    const accMap = ctMap.get(ct)!;

    const e = accMap.get(r.account) ?? { total: 0, likes: 0, comments: 0, reposts: 0, shares: 0, saves: 0, views: 0 };
    e.total += r.total;
    e.likes += r.likes ?? 0;
    e.comments += r.comments ?? 0;
    e.reposts += r.reposts ?? 0;
    e.shares += r.shares ?? 0;
    e.saves += r.saves ?? 0;
    e.views += r.views ?? 0;
    accMap.set(r.account, e);
  }

  const nodes: TreeNode[] = [];
  for (const [rootName, childMap] of map) {
    let rootTotal = 0;
    const children: TreeChildNode[] = [];
    for (const [childName, ctMap] of childMap) {
      let childTotal = 0;
      const contentTypes: ContentTypeNode[] = [];
      for (const [ctName, accMap] of ctMap) {
        let ctTotal = 0;
        const accounts: AccountNode[] = [];
        for (const [accName, m] of accMap) {
          ctTotal += m.total;
          accounts.push({ name: accName, ...m });
        }
        accounts.sort((a, b) => b.total - a.total);
        childTotal += ctTotal;
        contentTypes.push({ name: ctName, total: ctTotal, accounts });
      }
      contentTypes.sort((a, b) => b.total - a.total);
      rootTotal += childTotal;
      children.push({ name: childName, total: childTotal, contentTypes });
    }
    children.sort((a, b) => b.total - a.total);
    nodes.push({ name: rootName, total: rootTotal, children });
  }
  return nodes.sort((a, b) => b.total - a.total);
}

function fmtCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return (n / 1e6).toFixed(abs >= 1e7 ? 0 : 1).replace(".", ",") + "jt";
  if (abs >= 1_000) return (n / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace(".", ",") + "rb";
  return String(n);
}

/*
  Junction = fixed px from top where the dot, horizontal arm, and vertical
  segments meet.  Using a fixed offset instead of `top-1/2` guarantees lines
  stay connected even when a row expands its sub-tree.

  Values are computed so each level's junction aligns with its card center:
    L2 wrapper py-1 (4px) + card center ≈ 25px → J2 = 29
    L3 wrapper py-1 (4px) + card center ≈ 21px → J3 = 25
    L4 wrapper py-1 (4px) + card center ≈ 17px → J4 = 21

  The HArm between levels draws at the CHILD junction, which from the parent
  branch's coordinate system equals exactly J_parent (because J_child + P_parent = J_parent).
*/

function Branch({
  children,
  isFirst,
  isLast,
  isOnly,
  color = "bg-indigo-300/60",
  dotColor = "bg-indigo-400",
  delay = 0,
  junction = 29,
}: {
  children: React.ReactNode;
  isFirst: boolean;
  isLast: boolean;
  isOnly: boolean;
  color?: string;
  dotColor?: string;
  delay?: number;
  junction?: number;
}) {
  return (
    <div className="flex anim-slide" style={{ animationDelay: `${delay}ms` }}>
      <div className="relative shrink-0 self-stretch" style={{ width: 28 }}>
        {!isOnly && !isFirst && (
          <div
            className={`absolute left-[3px] top-0 w-[2px] ${color}`}
            style={{ height: junction }}
          />
        )}
        {!isOnly && !isLast && (
          <div
            className={`absolute left-[3px] w-[2px] ${color}`}
            style={{ top: junction, bottom: 0 }}
          />
        )}
        <div
          className={`absolute left-[3px] h-[2px] ${color}`}
          style={{ top: junction, right: 0 }}
        />
        {!isOnly && (
          <div
            className={`absolute w-[9px] h-[9px] rounded-full ${dotColor} ring-[2.5px] ring-white shadow-sm`}
            style={{ left: -0.5, top: junction - 4 }}
          />
        )}
      </div>
      {children}
    </div>
  );
}

function HArm({
  color = "bg-indigo-300/60",
  junction = 29,
}: {
  color?: string;
  junction?: number;
}) {
  return (
    <div className="shrink-0 relative anim-grow self-stretch" style={{ width: 36 }}>
      <div
        className={`absolute left-0 right-0 h-[2px] ${color}`}
        style={{ top: junction }}
      />
    </div>
  );
}

interface Props {
  from: string;
  to: string;
  view: "brand" | "platform";
  stage?: string;
  merk?: string | null;
}

export default function AwarenessTree({ from, to, view, stage = "awareness", merk = null }: Props) {
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedRoots, setExpandedRoots] = useState<Set<string>>(new Set());
  const [expandedChildren, setExpandedChildren] = useState<Set<string>>(new Set());
  const [expandedContentTypes, setExpandedContentTypes] = useState<Set<string>>(new Set());
  const [expandedContent, setExpandedContent] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError("");
        const params = new URLSearchParams();
        params.set("stage", stage);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const res = await fetch(`/api/data-analyst/funnel-breakdown?${params}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal");
        setRows(json.data.breakdown as BreakdownRow[]);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Gagal memuat");
      } finally {
        setLoading(false);
      }
    })();
  }, [from, to, stage]);

  useEffect(() => {
    setExpandedRoots(new Set());
    setExpandedChildren(new Set());
    setExpandedContentTypes(new Set());
    setExpandedContent(null);
  }, [view, stage, merk]);

  const tree = useMemo(() => {
    const filtered = merk
      ? rows.filter((r) => (r.merk ? r.merk.split(",").map((s) => s.trim()) : []).includes(merk))
      : rows;
    return buildTree(
      filtered,
      view === "brand" ? "brand" : "platform",
      view === "brand" ? "platform" : "brand",
    );
  }, [rows, view, merk]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-red-500 px-3 py-6">
        <AlertTriangle className="w-3.5 h-3.5" /> {error}
      </div>
    );
  }
  if (tree.length === 0) {
    return (
      <p className="text-center text-sm text-gray-400 py-10">
        Belum ada data {stage} periode ini.
      </p>
    );
  }

  const RootIcon = view === "brand" ? Store : Globe;

  return (
    <>
      <style>{`
        @keyframes slideIn {
          from { opacity: 0; transform: translateX(-14px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes growH {
          from { opacity: 0; transform: scaleX(0); }
          to   { opacity: 1; transform: scaleX(1); }
        }
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .anim-slide { animation: slideIn .4s cubic-bezier(.16,1,.3,1) both; }
        .anim-grow  { animation: growH .35s cubic-bezier(.16,1,.3,1) both; transform-origin: left; }
        .anim-fade  { animation: fadeUp .35s cubic-bezier(.16,1,.3,1) both; }
      `}</style>

      <div className="overflow-x-auto pb-2">
        <div className="inline-flex flex-col gap-2.5 min-w-fit">
          {tree.map((rootNode, ri) => {
            const isRootActive = expandedRoots.has(rootNode.name);

            return (
              <div
                key={rootNode.name}
                className="flex items-start anim-slide"
                style={{ animationDelay: `${ri * 60}ms` }}
              >
                {/* ── Level 1: Root (Toko / Platform) ── */}
                <button
                  onClick={() => {
                    setExpandedRoots((prev) => {
                      const next = new Set(prev);
                      if (next.has(rootNode.name)) next.delete(rootNode.name);
                      else next.add(rootNode.name);
                      return next;
                    });
                  }}
                  className={`text-left pl-3 pr-4 py-2.5 rounded-xl border-2 transition-all duration-300 min-w-[156px] group shrink-0 ${
                    isRootActive
                      ? "bg-gradient-to-br from-indigo-50 to-blue-50/60 border-indigo-400 shadow-lg shadow-indigo-200/40"
                      : "bg-white border-gray-200 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-100/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-all duration-300 ${
                        isRootActive
                          ? "bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-md shadow-indigo-300/50"
                          : "bg-gray-100 text-gray-400 group-hover:bg-indigo-100 group-hover:text-indigo-500"
                      }`}
                    >
                      <RootIcon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-bold truncate transition-colors ${
                          isRootActive ? "text-indigo-700" : "text-gray-800"
                        }`}
                      >
                        {rootNode.name}
                      </p>
                      <p className="text-[10px] font-mono font-semibold tabular-nums text-indigo-500/80 mt-0.5">
                        {rootNode.total.toLocaleString("id-ID")}
                      </p>
                    </div>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-300 ${
                        isRootActive ? "text-indigo-500 rotate-90" : "text-gray-300"
                      }`}
                    />
                  </div>
                </button>

                {/* ── Level 2: Child (Platform / Toko) ── */}
                {isRootActive && rootNode.children.length > 0 && (
                  <>
                    <HArm junction={29} />
                    <div className="flex flex-col">
                      {rootNode.children.map((child, ci, cArr) => {
                        const childKey = `${rootNode.name}::${child.name}`;
                        const isChildActive = expandedChildren.has(childKey);

                        return (
                          <Branch
                            key={child.name}
                            isFirst={ci === 0}
                            isLast={ci === cArr.length - 1}
                            isOnly={cArr.length === 1}
                            junction={29}
                            delay={80 + ci * 60}
                          >
                            <div className="flex items-start py-1">
                              <button
                                onClick={() =>
                                  setExpandedChildren((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(childKey)) next.delete(childKey);
                                    else next.add(childKey);
                                    return next;
                                  })
                                }
                                className={`text-left pl-3 pr-3.5 py-2 rounded-xl border-2 transition-all duration-300 min-w-[132px] shrink-0 group ${
                                  isChildActive
                                    ? "bg-gradient-to-br from-violet-50 to-purple-50/60 border-violet-400 shadow-lg shadow-violet-200/40"
                                    : "bg-white border-gray-200 hover:border-violet-300 hover:shadow-md hover:shadow-violet-100/40"
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className={`text-xs font-bold truncate transition-colors ${
                                        isChildActive ? "text-violet-700" : "text-gray-700"
                                      }`}
                                    >
                                      {child.name}
                                    </p>
                                    <p className="text-[10px] font-mono font-semibold tabular-nums text-violet-500/80 mt-0.5">
                                      {child.total.toLocaleString("id-ID")}
                                    </p>
                                  </div>
                                  <ChevronRight
                                    className={`w-3 h-3 shrink-0 transition-transform duration-300 ${
                                      isChildActive ? "text-violet-500 rotate-90" : "text-gray-300"
                                    }`}
                                  />
                                </div>
                              </button>

                              {/* ── Level 3: Type Konten ── */}
                              {isChildActive && child.contentTypes.length > 0 && (
                                <>
                                  <HArm color="bg-violet-300/50" junction={25} />
                                  <div className="flex flex-col">
                                    {child.contentTypes.map((ct, ti, tArr) => {
                                      const ctKey = `${childKey}::${ct.name}`;
                                      const isCTActive = expandedContentTypes.has(ctKey);

                                      return (
                                        <Branch
                                          key={ct.name}
                                          isFirst={ti === 0}
                                          isLast={ti === tArr.length - 1}
                                          isOnly={tArr.length === 1}
                                          color="bg-violet-300/50"
                                          dotColor="bg-violet-400"
                                          junction={25}
                                          delay={60 + ti * 50}
                                        >
                                          <div className="flex items-start py-1">
                                            <button
                                              onClick={() =>
                                                setExpandedContentTypes((prev) => {
                                                  const next = new Set(prev);
                                                  if (next.has(ctKey)) next.delete(ctKey);
                                                  else next.add(ctKey);
                                                  return next;
                                                })
                                              }
                                              className={`text-left pl-2.5 pr-3 py-1.5 rounded-xl border-2 transition-all duration-300 min-w-[118px] shrink-0 group ${
                                                isCTActive
                                                  ? "bg-gradient-to-br from-emerald-50 to-teal-50/60 border-emerald-400 shadow-lg shadow-emerald-200/40"
                                                  : "bg-white border-gray-200 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-100/40"
                                              }`}
                                            >
                                              <div className="flex items-center gap-1.5">
                                                <span
                                                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all duration-300 ${
                                                    isCTActive
                                                      ? "bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-sm shadow-emerald-300/50"
                                                      : "bg-gray-100 text-gray-400 group-hover:bg-emerald-100 group-hover:text-emerald-500"
                                                  }`}
                                                >
                                                  <Tag className="w-2.5 h-2.5" />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                  <p
                                                    className={`text-[11px] font-bold truncate transition-colors ${
                                                      isCTActive ? "text-emerald-700" : "text-gray-700"
                                                    }`}
                                                  >
                                                    {ct.name}
                                                  </p>
                                                  <p className="text-[10px] font-mono font-semibold tabular-nums text-emerald-500/80 mt-0.5">
                                                    {ct.total.toLocaleString("id-ID")}
                                                  </p>
                                                </div>
                                                <ChevronRight
                                                  className={`w-3 h-3 shrink-0 transition-transform duration-300 ${
                                                    isCTActive ? "text-emerald-500 rotate-90" : "text-gray-300"
                                                  }`}
                                                />
                                              </div>
                                            </button>

                                            {/* ── Level 4: Judul Konten ── */}
                                            {isCTActive && ct.accounts.length > 0 && (
                                              <>
                                                <HArm color="bg-emerald-300/50" junction={21} />
                                                <div className="flex flex-col">
                                                  {ct.accounts.map((acc, ai, aArr) => {
                                                    const accKey = `${ctKey}::${acc.name}`;
                                                    const isAccOpen = expandedContent === accKey;
                                                    const hasMetrics =
                                                      acc.likes + acc.comments + acc.reposts + acc.shares + acc.saves > 0;

                                                    return (
                                                      <Branch
                                                        key={acc.name}
                                                        isFirst={ai === 0}
                                                        isLast={ai === aArr.length - 1}
                                                        isOnly={aArr.length === 1}
                                                        color="bg-emerald-300/50"
                                                        dotColor="bg-emerald-400"
                                                        junction={21}
                                                        delay={40 + ai * 40}
                                                      >
                                                        <div className="py-1">
                                                          <button
                                                            onClick={() =>
                                                              hasMetrics &&
                                                              setExpandedContent(isAccOpen ? null : accKey)
                                                            }
                                                            className={`flex items-center gap-2 px-3 py-2 rounded-xl min-w-[120px] max-w-[280px] transition-all duration-200 ${
                                                              isAccOpen
                                                                ? "bg-gradient-to-br from-indigo-100/80 to-blue-100/60 border-2 border-indigo-300 shadow-md shadow-indigo-200/30"
                                                                : `bg-white border-2 border-gray-100 ${hasMetrics ? "hover:border-indigo-200 hover:shadow-md hover:shadow-indigo-100/30 cursor-pointer" : "cursor-default"}`
                                                            }`}
                                                          >
                                                            <Users
                                                              className={`w-3 h-3 shrink-0 transition-colors ${
                                                                isAccOpen ? "text-indigo-500" : "text-indigo-400/70"
                                                              }`}
                                                            />
                                                            <span className="text-[11px] font-semibold truncate text-gray-700 flex-1 text-left">
                                                              {acc.name}
                                                            </span>
                                                            <span
                                                              className={`text-[10px] font-mono font-bold tabular-nums shrink-0 ${
                                                                isAccOpen ? "text-indigo-500" : "text-indigo-400/70"
                                                              }`}
                                                            >
                                                              {acc.total.toLocaleString("id-ID")}
                                                            </span>
                                                            {hasMetrics && (
                                                              <ChevronRight
                                                                className={`w-3 h-3 shrink-0 transition-transform duration-200 ${
                                                                  isAccOpen
                                                                    ? "text-indigo-400 rotate-90"
                                                                    : "text-gray-300"
                                                                }`}
                                                              />
                                                            )}
                                                          </button>

                                                          {isAccOpen && hasMetrics && (
                                                            <div className="mt-2 ml-0.5 rounded-xl bg-white border border-gray-100 p-3 shadow-lg shadow-gray-200/40 anim-fade">
                                                              <div className="grid grid-cols-5 gap-1.5">
                                                                <MetricCard
                                                                  label="Like"
                                                                  value={acc.likes}
                                                                  color="text-rose-500"
                                                                  bg="bg-rose-50"
                                                                />
                                                                <MetricCard
                                                                  label="Komentar"
                                                                  value={acc.comments}
                                                                  color="text-amber-500"
                                                                  bg="bg-amber-50"
                                                                />
                                                                <MetricCard
                                                                  label="Repost"
                                                                  value={acc.reposts}
                                                                  color="text-sky-500"
                                                                  bg="bg-sky-50"
                                                                />
                                                                <MetricCard
                                                                  label="Share"
                                                                  value={acc.shares}
                                                                  color="text-violet-500"
                                                                  bg="bg-violet-50"
                                                                />
                                                                <MetricCard
                                                                  label="Simpan"
                                                                  value={acc.saves}
                                                                  color="text-emerald-500"
                                                                  bg="bg-emerald-50"
                                                                />
                                                              </div>
                                                            </div>
                                                          )}
                                                        </div>
                                                      </Branch>
                                                    );
                                                  })}
                                                </div>
                                              </>
                                            )}
                                          </div>
                                        </Branch>
                                      );
                                    })}
                                  </div>
                                </>
                              )}
                            </div>
                          </Branch>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function MetricCard({
  label,
  value,
  color,
  bg,
}: {
  label: string;
  value: number;
  color: string;
  bg: string;
}) {
  return (
    <div className={`rounded-lg ${bg} p-2 text-center transition-colors`}>
      <p className={`text-sm font-bold tabular-nums ${color}`}>{fmtCompact(value)}</p>
      <p className="text-[8px] font-bold uppercase tracking-wider text-gray-400 mt-0.5">{label}</p>
    </div>
  );
}
