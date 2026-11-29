"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, Users, Store, Globe, ChevronRight } from "lucide-react";

type Source = "marketing" | "konten";

interface BreakdownRow {
  source: Source;
  brand: string;
  platform: string;
  account: string;
  total: number;
}

interface TreeNode {
  name: string;
  total: number;
  children: TreeChildNode[];
}
interface TreeChildNode {
  name: string;
  total: number;
  accounts: { name: string; total: number }[];
}

function buildTree(
  rows: BreakdownRow[],
  rootKey: "brand" | "platform",
  childKey: "brand" | "platform",
): TreeNode[] {
  const map = new Map<string, Map<string, { total: number; accounts: Map<string, number> }>>();
  for (const r of rows) {
    const root = r[rootKey];
    const child = r[childKey];
    if (!map.has(root)) map.set(root, new Map());
    const cm = map.get(root)!;
    if (!cm.has(child)) cm.set(child, { total: 0, accounts: new Map() });
    const e = cm.get(child)!;
    e.total += r.total;
    e.accounts.set(r.account, (e.accounts.get(r.account) ?? 0) + r.total);
  }

  const nodes: TreeNode[] = [];
  for (const [rootName, children] of map.entries()) {
    let rootTotal = 0;
    const childNodes: TreeChildNode[] = [];
    for (const [childName, v] of children.entries()) {
      rootTotal += v.total;
      childNodes.push({
        name: childName,
        total: v.total,
        accounts: Array.from(v.accounts.entries())
          .map(([name, total]) => ({ name, total }))
          .sort((a, b) => b.total - a.total),
      });
    }
    nodes.push({
      name: rootName,
      total: rootTotal,
      children: childNodes.sort((a, b) => b.total - a.total),
    });
  }
  return nodes.sort((a, b) => b.total - a.total);
}

/* ── Reusable branch connector ─────────────────────────────────
   Renders the vertical + horizontal connector lines for one item
   in a siblings list.  Uses self-stretch so the vertical segments
   always span the full row height → lines are ALWAYS connected. */
function Branch({
  children,
  isFirst,
  isLast,
  isOnly,
  color = "bg-indigo-200",
  dotColor = "bg-indigo-300",
  delay = 0,
}: {
  children: React.ReactNode;
  isFirst: boolean;
  isLast: boolean;
  isOnly: boolean;
  color?: string;
  dotColor?: string;
  delay?: number;
}) {
  return (
    <div
      className="flex items-center anim-slide"
      style={{ animationDelay: `${delay}ms` }}
    >
      {/* Connector column — self-stretch fills full row height */}
      <div className="relative shrink-0 self-stretch" style={{ width: 28 }}>
        {/* Top vertical segment (not for first) */}
        {!isOnly && !isFirst && (
          <div className={`absolute left-[3px] top-0 h-1/2 w-0.5 ${color}`} />
        )}
        {/* Bottom vertical segment (not for last) */}
        {!isOnly && !isLast && (
          <div className={`absolute left-[3px] top-1/2 h-1/2 w-0.5 ${color}`} />
        )}
        {/* Horizontal arm */}
        <div className={`absolute left-[3px] top-1/2 -translate-y-px h-0.5 ${color}`} style={{ right: 0 }} />
        {/* Junction dot */}
        {!isOnly && (
          <div className={`absolute left-[1px] top-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full ${dotColor} ring-2 ring-white`} />
        )}
      </div>
      {children}
    </div>
  );
}

/* ── Horizontal arm between a parent node and its branch group ── */
function HArm({ color = "bg-indigo-200" }: { color?: string }) {
  return (
    <div className="shrink-0 flex items-center anim-grow" style={{ width: 32 }}>
      <div className={`w-full h-0.5 ${color}`} />
    </div>
  );
}

interface Props {
  from: string;
  to: string;
  view: "brand" | "platform";
  stage?: string;
}

export default function AwarenessTree({ from, to, view, stage = "awareness" }: Props) {
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedRoots, setExpandedRoots] = useState<Set<string>>(new Set());
  const [expandedChildren, setExpandedChildren] = useState<Set<string>>(new Set());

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
  }, [view, stage]);

  const tree = useMemo(
    () => buildTree(rows, view === "brand" ? "brand" : "platform", view === "brand" ? "platform" : "brand"),
    [rows, view],
  );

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
    return <p className="text-center text-sm text-gray-400 py-10">Belum ada data {stage} periode ini.</p>;
  }

  const RootIcon = view === "brand" ? Store : Globe;

  return (
    <>
      <style>{`
        @keyframes slideIn {
          from { opacity: 0; transform: translateX(-12px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes growH {
          from { opacity: 0; transform: scaleX(0); }
          to   { opacity: 1; transform: scaleX(1); }
        }
        .anim-slide { animation: slideIn .35s cubic-bezier(.16,1,.3,1) both; }
        .anim-grow  { animation: growH .3s cubic-bezier(.16,1,.3,1) both; transform-origin: left; }
      `}</style>

      <div className="overflow-x-auto pb-2">
        <div className="inline-flex flex-col gap-2 min-w-fit">
          {tree.map((rootNode, ri) => {
            const isRootActive = expandedRoots.has(rootNode.name);

            return (
              <div
                key={rootNode.name}
                className="flex items-center anim-slide"
                style={{ animationDelay: `${ri * 60}ms` }}
              >
                {/* ── Level 1: Root node card ── */}
                <button
                  onClick={() => {
                    setExpandedRoots((prev) => {
                      const next = new Set(prev);
                      if (next.has(rootNode.name)) next.delete(rootNode.name);
                      else next.add(rootNode.name);
                      return next;
                    });
                  }}
                  className={`text-left pl-3 pr-4 py-2.5 rounded-xl border-2 transition-all duration-300 min-w-[150px] group shrink-0 ${
                    isRootActive
                      ? "bg-indigo-50 border-indigo-400 shadow-lg shadow-indigo-100/60"
                      : "bg-white border-gray-200 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-50"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isRootActive
                          ? "bg-indigo-500 text-white"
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
                      <p className="text-[10px] font-mono font-semibold tabular-nums text-indigo-500 mt-0.5">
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

                {/* ── Level 2: Children branch ── */}
                {isRootActive && rootNode.children.length > 0 && (
                  <>
                    <HArm />
                    <div className="flex flex-col">
                      {rootNode.children.map((child, ci, cArr) => {
                        const childKey = `${rootNode.name}::${child.name}`;
                        const isChildActive = expandedChildren.has(childKey);
                        const isOnlyChild = cArr.length === 1;

                        return (
                          <Branch
                            key={child.name}
                            isFirst={ci === 0}
                            isLast={ci === cArr.length - 1}
                            isOnly={isOnlyChild}
                            delay={80 + ci * 60}
                          >
                            <div className="flex items-center py-1">
                              {/* Child card */}
                              <button
                                onClick={() =>
                                  setExpandedChildren((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(childKey)) next.delete(childKey);
                                    else next.add(childKey);
                                    return next;
                                  })
                                }
                                className={`text-left pl-3 pr-3.5 py-2 rounded-lg border-2 transition-all duration-300 min-w-[128px] shrink-0 group ${
                                  isChildActive
                                    ? "bg-violet-50 border-violet-300 shadow-md shadow-violet-50"
                                    : "bg-white border-gray-200 hover:border-violet-300 hover:shadow-sm"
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
                                    <p className="text-[10px] font-mono font-semibold tabular-nums text-violet-500 mt-0.5">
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

                              {/* ── Level 3: Account leaves ── */}
                              {isChildActive && child.accounts.length > 0 && (
                                <>
                                  <HArm color="bg-violet-200" />
                                  <div className="flex flex-col">
                                    {child.accounts.map((acc, ai, aArr) => (
                                      <Branch
                                        key={acc.name}
                                        isFirst={ai === 0}
                                        isLast={ai === aArr.length - 1}
                                        isOnly={aArr.length === 1}
                                        color="bg-violet-200"
                                        dotColor="bg-violet-300"
                                        delay={40 + ai * 40}
                                      >
                                        <div className="py-0.5">
                                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-50/80 border border-indigo-100 min-w-[112px] hover:bg-indigo-100/60 transition-colors duration-200">
                                            <Users className="w-3 h-3 shrink-0 text-indigo-400" />
                                            <span className="text-[11px] font-semibold truncate text-indigo-700 flex-1">
                                              {acc.name}
                                            </span>
                                            <span className="text-[10px] font-mono font-bold tabular-nums text-indigo-400">
                                              {acc.total.toLocaleString("id-ID")}
                                            </span>
                                          </div>
                                        </div>
                                      </Branch>
                                    ))}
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
