"use client";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  Eye, Store, Layers, Loader2, AlertTriangle,
  Megaphone, Clapperboard, ChevronDown, ChevronRight,
  Users, X, GitBranch,
} from "lucide-react";

type Source = "marketing" | "konten";

interface BreakdownRow {
  source: Source;
  brand: string;
  platform: string;
  account: string;
  total: number;
}

interface Props {
  from: string;
  to: string;
  periodLabel: string;
  onClose: () => void;
}

const SOURCE_META: Record<Source, { label: string; icon: typeof Megaphone; cls: string }> = {
  marketing: { label: "Marketing", icon: Megaphone, cls: "text-violet-600" },
  konten: { label: "Konten", icon: Clapperboard, cls: "text-rose-600" },
};

interface TreeNode {
  name: string;
  total: number;
  children: TreeChild[];
}
interface TreeChild {
  name: string;
  total: number;
  source: Source;
  accounts: { name: string; total: number }[];
}

function buildTree(
  rows: BreakdownRow[],
  rootKey: "brand" | "platform",
  childKey: "brand" | "platform",
): TreeNode[] {
  const map = new Map<string, Map<string, { total: number; source: Source; accounts: Map<string, number> }>>();
  for (const r of rows) {
    const root = r[rootKey];
    const child = r[childKey];
    if (!map.has(root)) map.set(root, new Map());
    const cm = map.get(root)!;
    const key = `${child}|${r.source}`;
    if (!cm.has(key)) cm.set(key, { total: 0, source: r.source, accounts: new Map() });
    const e = cm.get(key)!;
    e.total += r.total;
    e.accounts.set(r.account, (e.accounts.get(r.account) ?? 0) + r.total);
  }

  const nodes: TreeNode[] = [];
  for (const [rootName, children] of map.entries()) {
    let rootTotal = 0;
    for (const [, v] of children.entries()) {
      rootTotal += v.total;
    }
    const mergedChildren = new Map<string, TreeChild>();
    for (const [key, v] of children.entries()) {
      const childName = key.split("|")[0];
      if (!mergedChildren.has(childName + "|" + v.source)) {
        mergedChildren.set(childName + "|" + v.source, {
          name: childName,
          total: 0,
          source: v.source,
          accounts: [],
        });
      }
      const mc = mergedChildren.get(childName + "|" + v.source)!;
      mc.total += v.total;
      mc.accounts.push(
        ...Array.from(v.accounts.entries()).map(([name, total]) => ({ name, total }))
      );
    }
    nodes.push({
      name: rootName,
      total: rootTotal,
      children: Array.from(mergedChildren.values()).sort((a, b) => b.total - a.total),
    });
  }
  return nodes.sort((a, b) => b.total - a.total);
}

function AnimatedHeight({ open, children }: { open: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (ref.current) {
      setHeight(open ? ref.current.scrollHeight : 0);
    }
  }, [open, children]);

  return (
    <div
      style={{ height, opacity: open ? 1 : 0 }}
      className="overflow-hidden transition-all duration-400 ease-in-out"
    >
      <div ref={ref}>{children}</div>
    </div>
  );
}

function RootNode({ node, childLabel, defaultOpen }: { node: TreeNode; childLabel: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const Icon = open ? ChevronDown : ChevronRight;

  return (
    <div className={`transition-all duration-300 ${open ? "" : ""}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-300 group ${
          open
            ? "bg-gradient-to-r from-violet-50 to-fuchsia-50 border border-violet-200 shadow-sm"
            : "bg-white border border-gray-100 hover:border-violet-200 hover:shadow-sm"
        }`}
      >
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all duration-300 ${
          open
            ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 shadow-lg shadow-violet-200"
            : "bg-gray-100 group-hover:bg-violet-100"
        }`}>
          <Store className={`w-4 h-4 transition-colors ${open ? "text-white" : "text-gray-500 group-hover:text-violet-600"}`} />
        </span>
        <div className="flex-1 min-w-0 text-left">
          <p className={`text-sm font-bold truncate transition-colors ${open ? "text-violet-800" : "text-gray-800"}`}>
            {node.name}
          </p>
          <p className="text-[10px] text-gray-400">
            {node.children.length} {childLabel.toLowerCase()}
          </p>
        </div>
        <span className="font-mono font-bold text-sm tabular-nums text-violet-700 shrink-0">
          {node.total.toLocaleString("id-ID")}
        </span>
        <Icon className={`w-4 h-4 shrink-0 transition-transform duration-300 ${open ? "text-violet-600" : "text-gray-400"}`} />
      </button>

      <AnimatedHeight open={open}>
        <div className="ml-5 pl-4 border-l-2 border-violet-200 mt-2 space-y-2 pb-1">
          {node.children.map((child, ci) => (
            <ChildNode key={`${child.name}-${child.source}-${ci}`} child={child} />
          ))}
        </div>
      </AnimatedHeight>
    </div>
  );
}

function ChildNode({ child }: { child: TreeChild }) {
  const [open, setOpen] = useState(false);
  const sm = SOURCE_META[child.source];
  const SrcIcon = sm.icon;
  const Arrow = open ? ChevronDown : ChevronRight;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl transition-all duration-300 ${
          open
            ? "bg-white border border-gray-200 shadow-sm"
            : "hover:bg-gray-50 border border-transparent"
        }`}
      >
        <span className="relative">
          <GitBranch className={`w-3.5 h-3.5 transition-colors ${open ? "text-violet-500" : "text-gray-300"}`} />
        </span>
        <div className="flex-1 min-w-0 text-left">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-gray-800 truncate">{child.name}</span>
            <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold ${sm.cls}`}>
              <SrcIcon className="w-2.5 h-2.5" />
            </span>
          </div>
        </div>
        <span className="font-mono font-semibold text-xs tabular-nums text-gray-700 shrink-0">
          {child.total.toLocaleString("id-ID")}
        </span>
        <Arrow className={`w-3.5 h-3.5 shrink-0 transition-all duration-300 ${open ? "text-violet-500" : "text-gray-300"}`} />
      </button>

      <AnimatedHeight open={open}>
        <div className="ml-4 pl-3 border-l-2 border-gray-100 mt-1 space-y-0.5 pb-1">
          {child.accounts.map((acc, i) => (
            <div
              key={i}
              className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-violet-50/50 transition-colors duration-200"
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <Users className="w-3 h-3 text-gray-300 shrink-0" />
              <span className="text-[11px] text-gray-600 truncate flex-1">{acc.name}</span>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-violet-600 shrink-0">
                {acc.total.toLocaleString("id-ID")}
              </span>
            </div>
          ))}
        </div>
      </AnimatedHeight>
    </div>
  );
}

export default function AwarenessBreakdownModal({ from, to, periodLabel, onClose }: Props) {
  const [view, setView] = useState<"brand" | "platform">("brand");
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setLoading(true); setError("");
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const res = await fetch(`/api/data-analyst/awareness-breakdown?${params}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal");
        setRows(json.data.breakdown as BreakdownRow[]);
        setTotal(json.data.total);
      } catch (err: any) { setError(err.message); } finally { setLoading(false); }
    })();
  }, [from, to]);

  const treeByBrand = useMemo(() => buildTree(rows, "brand", "platform"), [rows]);
  const treeByPlatform = useMemo(() => buildTree(rows, "platform", "brand"), [rows]);

  const activeTree = view === "brand" ? treeByBrand : treeByPlatform;
  const childLabel = view === "brand" ? "Platform" : "Toko";

  return (
    <div className="bg-white rounded-3xl border border-gray-100 shadow-sm ring-1 ring-gray-50 overflow-hidden animate-in">
      <style jsx>{`
        .animate-in {
          animation: slideIn 0.4s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateY(-12px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-violet-200">
            <Eye className="w-4 h-4 text-white" />
          </span>
          <div>
            <h2 className="text-base font-bold text-gray-900">Awareness Breakdown</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {periodLabel} · Total <span className="font-bold text-violet-700">{total.toLocaleString("id-ID")}</span>
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab switcher */}
      <div className="px-5 sm:px-6 pt-4 pb-2 flex items-center justify-between">
        <div className="inline-flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-full p-1">
          <button onClick={() => setView("brand")}
            className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full text-xs font-semibold transition-all duration-300 ${
              view === "brand"
                ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-sm"
                : "text-gray-500 hover:text-gray-800 hover:bg-white"
            }`}>
            <Store className="w-3.5 h-3.5" /> Berdasarkan Toko
          </button>
          <button onClick={() => setView("platform")}
            className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full text-xs font-semibold transition-all duration-300 ${
              view === "platform"
                ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-sm"
                : "text-gray-500 hover:text-gray-800 hover:bg-white"
            }`}>
            <Layers className="w-3.5 h-3.5" /> Berdasarkan Platform
          </button>
        </div>
        <div className="hidden sm:flex items-center gap-3 text-[10px] text-gray-400">
          <span className="inline-flex items-center gap-1"><Megaphone className="w-3 h-3 text-violet-500" /> Marketing</span>
          <span className="inline-flex items-center gap-1"><Clapperboard className="w-3 h-3 text-rose-500" /> Konten</span>
        </div>
      </div>

      {/* Tree content */}
      <div className="px-5 sm:px-6 pb-5 pt-2">
        {error && (
          <p className="flex items-center gap-1.5 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
            <AlertTriangle className="w-3.5 h-3.5" /> {error}
          </p>
        )}
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-violet-500" />
          </div>
        ) : activeTree.length === 0 ? (
          <p className="text-center text-sm text-gray-400 py-10">Belum ada data awareness pada periode ini.</p>
        ) : (
          <div className="space-y-2.5">
            {activeTree.map((node, i) => (
              <RootNode
                key={`${view}-${node.name}`}
                node={node}
                childLabel={childLabel}
                defaultOpen={i === 0}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
