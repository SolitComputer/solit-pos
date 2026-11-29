"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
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

interface Props {
  from: string;
  to: string;
  view: "brand" | "platform";
}

const ease = [0.16, 1, 0.3, 1] as const;

export default function AwarenessTree({ from, to, view }: Props) {
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedRoot, setExpandedRoot] = useState<string | null>(null);
  const [expandedChild, setExpandedChild] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError("");
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const res = await fetch(`/api/data-analyst/awareness-breakdown?${params}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal");
        setRows(json.data.breakdown as BreakdownRow[]);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Gagal memuat");
      } finally {
        setLoading(false);
      }
    })();
  }, [from, to]);

  useEffect(() => {
    setExpandedRoot(null);
    setExpandedChild(null);
  }, [view]);

  const tree = useMemo(
    () => buildTree(rows, view === "brand" ? "brand" : "platform", view === "brand" ? "platform" : "brand"),
    [rows, view],
  );

  const activeRoot = useMemo(() => tree.find((n) => n.name === expandedRoot), [tree, expandedRoot]);
  const activeChild = useMemo(
    () => activeRoot?.children.find((c) => c.name === expandedChild),
    [activeRoot, expandedChild],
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
    return <p className="text-center text-sm text-gray-400 py-10">Belum ada data awareness periode ini.</p>;
  }

  const RootIcon = view === "brand" ? Store : Globe;

  return (
    <div className="flex items-start gap-0 overflow-x-auto pb-2 min-h-[260px]">
      {/* Level 1: Root nodes */}
      <div className="flex flex-col gap-2.5 shrink-0">
        {tree.map((node, i) => {
          const isActive = expandedRoot === node.name;
          return (
            <motion.button
              key={node.name}
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.06, duration: 0.35, ease }}
              onClick={() => {
                setExpandedRoot(isActive ? null : node.name);
                setExpandedChild(null);
              }}
              className={`relative text-left pl-3.5 pr-4 py-3 rounded-xl border-2 transition-all duration-300 min-w-[150px] group ${
                isActive
                  ? "bg-indigo-50 border-indigo-400 shadow-md shadow-indigo-100"
                  : "bg-white border-gray-200 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-50"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  isActive ? "bg-indigo-500 text-white" : "bg-gray-100 text-gray-400 group-hover:bg-indigo-100 group-hover:text-indigo-500"
                }`}>
                  <RootIcon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-bold truncate transition-colors ${isActive ? "text-indigo-700" : "text-gray-800"}`}>
                    {node.name}
                  </p>
                  <p className="text-[10px] font-mono font-semibold tabular-nums text-indigo-500 mt-0.5">
                    {node.total.toLocaleString("id-ID")}
                  </p>
                </div>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 transition-all duration-300 ${
                  isActive ? "text-indigo-500 rotate-90" : "text-gray-300"
                }`} />
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Connector Level 1 → 2 */}
      <AnimatePresence mode="wait">
        {activeRoot && activeRoot.children.length > 0 && (
          <motion.div
            key={`c1-${expandedRoot}`}
            initial={{ opacity: 0, scaleX: 0 }}
            animate={{ opacity: 1, scaleX: 1 }}
            exit={{ opacity: 0, scaleX: 0 }}
            transition={{ duration: 0.3, ease }}
            style={{ transformOrigin: "left" }}
            className="flex items-center self-center shrink-0"
          >
            <svg width="40" height="2" className="shrink-0">
              <line x1="0" y1="1" x2="40" y2="1" stroke="#C7D2FE" strokeWidth="2" />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Level 2: Child nodes */}
      <AnimatePresence mode="wait">
        {activeRoot && activeRoot.children.length > 0 && (
          <motion.div
            key={`ch-${expandedRoot}`}
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.35, ease }}
            className="relative flex flex-col gap-2 shrink-0"
          >
            {/* Vertical spine */}
            {activeRoot.children.length > 1 && (
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: 0.12, duration: 0.35, ease }}
                className="absolute left-0 top-5 bottom-5 w-0.5 rounded-full bg-indigo-200"
                style={{ transformOrigin: "top" }}
              />
            )}

            {activeRoot.children.map((child, i) => {
              const isChildActive = expandedChild === child.name;
              return (
                <motion.div
                  key={child.name}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.08 + i * 0.07, duration: 0.3, ease }}
                  className="flex items-center"
                >
                  <svg width="14" height="2" className="shrink-0">
                    <line x1="0" y1="1" x2="14" y2="1" stroke="#C7D2FE" strokeWidth="1.5" />
                  </svg>
                  <button
                    onClick={() => setExpandedChild(isChildActive ? null : child.name)}
                    className={`text-left pl-3 pr-3.5 py-2.5 rounded-lg border-2 transition-all duration-300 min-w-[130px] group ${
                      isChildActive
                        ? "bg-violet-50 border-violet-300 shadow-md shadow-violet-50"
                        : "bg-white border-gray-200 hover:border-violet-300 hover:shadow-sm"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className={`text-xs font-bold truncate transition-colors ${isChildActive ? "text-violet-700" : "text-gray-700"}`}>
                          {child.name}
                        </p>
                        <p className="text-[10px] font-mono font-semibold tabular-nums text-violet-500 mt-0.5">
                          {child.total.toLocaleString("id-ID")}
                        </p>
                      </div>
                      <ChevronRight className={`w-3 h-3 shrink-0 transition-all duration-300 ${
                        isChildActive ? "text-violet-500 rotate-90" : "text-gray-300"
                      }`} />
                    </div>
                  </button>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Connector Level 2 → 3 */}
      <AnimatePresence mode="wait">
        {activeChild && activeChild.accounts.length > 0 && (
          <motion.div
            key={`c2-${expandedChild}`}
            initial={{ opacity: 0, scaleX: 0 }}
            animate={{ opacity: 1, scaleX: 1 }}
            exit={{ opacity: 0, scaleX: 0 }}
            transition={{ duration: 0.25, ease }}
            style={{ transformOrigin: "left" }}
            className="flex items-center self-center shrink-0"
          >
            <svg width="32" height="2" className="shrink-0">
              <line x1="0" y1="1" x2="32" y2="1" stroke="#DDD6FE" strokeWidth="2" />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Level 3: Account nodes (leaves) */}
      <AnimatePresence mode="wait">
        {activeChild && activeChild.accounts.length > 0 && (
          <motion.div
            key={`acc-${expandedChild}`}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.3, ease }}
            className="relative flex flex-col gap-1.5 shrink-0"
          >
            {activeChild.accounts.length > 1 && (
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: 0.08, duration: 0.3, ease }}
                className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-violet-100"
                style={{ transformOrigin: "top" }}
              />
            )}

            {activeChild.accounts.map((acc, i) => (
              <motion.div
                key={acc.name}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.04 + i * 0.05, duration: 0.25, ease }}
                className="flex items-center"
              >
                <svg width="10" height="2" className="shrink-0">
                  <line x1="0" y1="1" x2="10" y2="1" stroke="#DDD6FE" strokeWidth="1" />
                </svg>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-indigo-50/80 border border-indigo-100 min-w-[115px] hover:bg-indigo-100/60 transition-colors duration-200">
                  <Users className="w-3 h-3 shrink-0 text-indigo-400" />
                  <span className="text-[11px] font-semibold truncate text-indigo-700 flex-1">
                    {acc.name}
                  </span>
                  <span className="text-[10px] font-mono font-bold tabular-nums text-indigo-400">
                    {acc.total.toLocaleString("id-ID")}
                  </span>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
