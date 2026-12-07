"use client";

import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";

const CATEGORIAS = ["Hernia", "Hernias 2", "Escoliosis", "Ninguno", "Antiguo"] as const;
const ETAPAS = ["Leads", "Interacciones", "Ofrecimiento de servicio", "Citas"] as const;
const DISPLAY_CATS: Record<string, string> = { Hernia: "Hernias 1" };
const displayCat = (c: string) => DISPLAY_CATS[c] ?? c;

type Evento = {
  id: number;
  created_at: string;
  categoria: string;
  etapa: string;
  registrado_por: string;
  nota: string | null;
};

type HistoricoRow = {
  fecha: string;
  categoria: string;
  leads: number | null;
  interacciones: number | null;
  ofrecimientos: number | null;
  citas: number | null;
};

type ApiList<T> = { data: T[] };

type Totals = { leads: number; interacciones: number; ofrecimientos: number; citas: number };

function todayLaPaz(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/La_Paz" });
}

function dayBounds(dateStr: string) {
  return {
    desde: `${dateStr}T00:00:00-04:00`,
    hasta: `${dateStr}T23:59:59.999-04:00`,
  };
}

function formatDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-");
  const months = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  return `${parseInt(d)} ${months[parseInt(m) - 1]} ${y}`;
}

function shiftDay(dateStr: string, delta: number): string {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

function firstOfMonth(): string {
  const now = new Date();
  const lp = new Date(now.toLocaleString("en-US", { timeZone: "America/La_Paz" }));
  return `${lp.getFullYear()}-${String(lp.getMonth() + 1).padStart(2, "0")}-01`;
}

function threeMonthsAgo(): string {
  const now = new Date();
  const lp = new Date(now.toLocaleString("en-US", { timeZone: "America/La_Paz" }));
  lp.setMonth(lp.getMonth() - 3);
  return lp.toISOString().slice(0, 10);
}

function getWeekStart(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
}

function pct(num: number, den: number): string {
  return den > 0 ? ((num / den) * 100).toFixed(2) : "0.00";
}

function aggregateHistorico(rows: HistoricoRow[]) {
  const byCategory: Record<string, Totals> = {};
  for (const cat of CATEGORIAS) {
    byCategory[cat] = { leads: 0, interacciones: 0, ofrecimientos: 0, citas: 0 };
  }
  const total: Totals = { leads: 0, interacciones: 0, ofrecimientos: 0, citas: 0 };

  for (const r of rows) {
    if (byCategory[r.categoria]) {
      byCategory[r.categoria].leads += r.leads ?? 0;
      byCategory[r.categoria].interacciones += r.interacciones ?? 0;
      byCategory[r.categoria].ofrecimientos += r.ofrecimientos ?? 0;
      byCategory[r.categoria].citas += r.citas ?? 0;
    }
    total.leads += r.leads ?? 0;
    total.interacciones += r.interacciones ?? 0;
    total.ofrecimientos += r.ofrecimientos ?? 0;
    total.citas += r.citas ?? 0;
  }

  return { byCategory, total };
}

export function LeadsDiarioHub() {
  const qc = useQueryClient();

  const [selectedDate, setSelectedDate] = useState(todayLaPaz);
  const isToday = selectedDate === todayLaPaz();
  const bounds = useMemo(() => dayBounds(selectedDate), [selectedDate]);

  const [rangeFrom, setRangeFrom] = useState(firstOfMonth);
  const [rangeTo, setRangeTo] = useState(todayLaPaz);

  const [viewMode, setViewMode] = useState<"diario" | "semanal" | "mensual">("semanal");
  const [catFilter, setCatFilter] = useState("Todas");
  const [stageFilter, setStageFilter] = useState("Leads");

  // ── Queries ──

  const eventos = useQuery({
    queryKey: ["leads-diario", selectedDate],
    queryFn: () =>
      apiClient.get<ApiList<Evento>>(
        `/api/v1/leads-diario?desde=${encodeURIComponent(bounds.desde)}&hasta=${encodeURIComponent(bounds.hasta)}`,
      ),
  });

  const rangeData = useQuery({
    queryKey: ["leads-historico-range", rangeFrom, rangeTo],
    queryFn: () =>
      apiClient.get<ApiList<HistoricoRow>>(
        `/api/v1/leads-diario?historico&d1=${rangeFrom}&d2=${rangeTo}`,
      ),
  });

  const evoData = useQuery({
    queryKey: ["leads-historico-evo"],
    queryFn: () =>
      apiClient.get<ApiList<HistoricoRow>>(
        `/api/v1/leads-diario?historico&d1=${threeMonthsAgo()}&d2=${todayLaPaz()}`,
      ),
  });

  const registrar = useMutation({
    mutationFn: (body: { categoria: string; etapa: string }) =>
      apiClient.post<{ data: Evento }>("/api/v1/leads-diario", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leads-diario", selectedDate] }),
  });

  const borrar = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/api/v1/leads-diario?id=${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["leads-diario", selectedDate] }),
  });

  // ── Computed: daily ──

  const matrix = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const cat of CATEGORIAS) {
      m[cat] = {};
      for (const et of ETAPAS) m[cat][et] = 0;
    }
    if (!eventos.data?.data) return m;
    for (const ev of eventos.data.data) {
      if (m[ev.categoria]?.[ev.etapa] !== undefined) {
        m[ev.categoria][ev.etapa]++;
      }
    }
    return m;
  }, [eventos.data]);

  const totals = useMemo(() => {
    const t: Record<string, number> = {};
    for (const et of ETAPAS) {
      t[et] = CATEGORIAS.reduce((sum, cat) => sum + (matrix[cat]?.[et] ?? 0), 0);
    }
    return t;
  }, [matrix]);

  const grandTotal = useMemo(
    () => ETAPAS.reduce((sum, et) => sum + (totals[et] ?? 0), 0),
    [totals],
  );

  // ── Computed: range summary ──

  const rangeSummary = useMemo(
    () => aggregateHistorico(rangeData.data?.data ?? []),
    [rangeData.data],
  );

  // ── Computed: evolution ──

  const evolution = useMemo(() => {
    const rows = evoData.data?.data ?? [];
    if (rows.length === 0)
      return {
        periods: [] as EvoPeriod[],
        kpis: { avg: 0, best: { value: 0, label: "" }, convRate: 0, last: { value: 0, label: "", change: null as number | null } },
      };

    const filtered = catFilter === "Todas" ? rows : rows.filter((r) => displayCat(r.categoria) === catFilter);

    const groups: Record<string, Totals> = {};
    for (const r of filtered) {
      const key = viewMode === "diario" ? r.fecha : viewMode === "semanal" ? getWeekStart(r.fecha) : r.fecha.slice(0, 7);
      if (!groups[key]) groups[key] = { leads: 0, interacciones: 0, ofrecimientos: 0, citas: 0 };
      groups[key].leads += r.leads ?? 0;
      groups[key].interacciones += r.interacciones ?? 0;
      groups[key].ofrecimientos += r.ofrecimientos ?? 0;
      groups[key].citas += r.citas ?? 0;
    }

    const sortedKeys = Object.keys(groups).sort();
    const sf = stageFilter === "Interacciones" ? "interacciones" : stageFilter === "Ofrecimientos" ? "ofrecimientos" : stageFilter === "Citas" ? "citas" : "leads";
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

    const periods: EvoPeriod[] = sortedKeys.map((key, i) => {
      const g = groups[key];
      const value = g[sf];
      const prevValue = i > 0 ? groups[sortedKeys[i - 1]][sf] : null;
      const change = prevValue !== null && prevValue > 0 ? ((value - prevValue) / prevValue) * 100 : null;
      const convRate = g.leads > 0 ? (g.citas / g.leads) * 100 : 0;

      let label: string;
      if (viewMode === "diario") {
        label = formatDate(key);
      } else if (viewMode === "semanal") {
        const end = shiftDay(key, 6);
        const [, sm, sd] = key.split("-");
        const [, em, ed] = end.split("-");
        label = `${parseInt(sd)} ${months[parseInt(sm) - 1]} – ${parseInt(ed)} ${months[parseInt(em) - 1]}`;
      } else {
        const [y, m] = key.split("-");
        label = `${months[parseInt(m) - 1].charAt(0).toUpperCase() + months[parseInt(m) - 1].slice(1)} ${y}`;
      }

      return { key, label, value, ...g, convRate, change };
    });

    const complete = periods.slice(0, -1);
    const avg = complete.length > 0 ? complete.reduce((s, p) => s + p.value, 0) / complete.length : 0;
    const values = periods.map((p) => p.value);
    const bestIdx = values.indexOf(Math.max(...values));
    const best = periods[bestIdx] ?? { value: 0, label: "" };
    const totalLeads = periods.reduce((s, p) => s + p.leads, 0);
    const totalCitas = periods.reduce((s, p) => s + p.citas, 0);
    const convRate = totalLeads > 0 ? (totalCitas / totalLeads) * 100 : 0;
    const last = periods[periods.length - 1] ?? { value: 0, label: "", change: null };

    return { periods, kpis: { avg, best, convRate, last } };
  }, [evoData.data, viewMode, catFilter, stageFilter]);

  const handleUndo = useCallback(
    (cat: string, etapa: string) => {
      if (!eventos.data?.data) return;
      const matching = eventos.data.data.filter((e) => e.categoria === cat && e.etapa === etapa).sort((a, b) => b.id - a.id);
      if (matching.length > 0) borrar.mutate(matching[0].id);
    },
    [eventos.data, borrar],
  );

  const generateReport = useCallback(
    (format: "pdf" | "word") => {
      const s = rangeSummary;
      const html = `<html><head><meta charset="utf-8"><title>Reporte Leads ${rangeFrom} a ${rangeTo}</title>
<style>body{font-family:system-ui;padding:40px;max-width:800px;margin:0 auto}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #ddd;padding:8px;text-align:center}th{background:#f5f5f5}h1{font-size:24px}h2{font-size:18px;margin-top:32px}.kpi{font-size:48px;font-weight:bold;margin:16px 0}.sub{color:#666;font-size:14px}</style></head><body>
<h1>Reporte de Leads</h1><p>${formatDate(rangeFrom)} — ${formatDate(rangeTo)}</p>
<div class="kpi">${s.total.citas} <span style="font-size:18px;color:#666">citas cerradas</span></div>
<p class="sub">${pct(s.total.citas, s.total.leads)}% de ${s.total.leads} leads</p>
<h2>Funnel</h2><table><tr><th>Etapa</th><th>Cantidad</th><th>% del anterior</th></tr>
<tr><td>Leads</td><td>${s.total.leads}</td><td>—</td></tr>
<tr><td>Interacciones</td><td>${s.total.interacciones}</td><td>${pct(s.total.interacciones, s.total.leads)}%</td></tr>
<tr><td>Ofrecimientos</td><td>${s.total.ofrecimientos}</td><td>${pct(s.total.ofrecimientos, s.total.interacciones)}%</td></tr>
<tr><td>Citas</td><td>${s.total.citas}</td><td>${pct(s.total.citas, s.total.ofrecimientos)}%</td></tr></table>
<h2>Por categoría</h2><table><tr><th>Categoría</th><th>Leads</th><th>Interac.</th><th>Ofrec.</th><th>Citas</th><th>L→C</th></tr>
${CATEGORIAS.map((cat) => { const c = s.byCategory[cat]; return `<tr><td>${displayCat(cat)}</td><td>${c.leads}</td><td>${c.interacciones}</td><td>${c.ofrecimientos}</td><td>${c.citas}</td><td>${pct(c.citas, c.leads)}%</td></tr>`; }).join("")}
<tr style="font-weight:bold"><td>Total</td><td>${s.total.leads}</td><td>${s.total.interacciones}</td><td>${s.total.ofrecimientos}</td><td>${s.total.citas}</td><td>${pct(s.total.citas, s.total.leads)}%</td></tr></table>
<h2>Indicadores de conversión</h2><table><tr><th>Indicador</th><th>%</th><th>Detalle</th></tr>
<tr><td>Interacciones / Leads</td><td>${pct(s.total.interacciones, s.total.leads)}%</td><td>${s.total.interacciones} de ${s.total.leads}</td></tr>
<tr><td>Ofrecimientos / Interacciones</td><td>${pct(s.total.ofrecimientos, s.total.interacciones)}%</td><td>${s.total.ofrecimientos} de ${s.total.interacciones}</td></tr>
<tr><td>Citas / Ofrecimientos</td><td>${pct(s.total.citas, s.total.ofrecimientos)}%</td><td>${s.total.citas} de ${s.total.ofrecimientos}</td></tr>
<tr><td>Citas / Leads</td><td>${pct(s.total.citas, s.total.leads)}%</td><td>${s.total.citas} de ${s.total.leads}</td></tr></table>
<p style="color:#999;margin-top:40px;font-size:12px">Generado por ARM · RIVAIB</p></body></html>`;

      if (format === "pdf") {
        const w = window.open("", "_blank");
        if (w) {
          w.document.write(html);
          w.document.close();
          w.print();
        }
      } else {
        const blob = new Blob([html], { type: "application/msword" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `reporte-leads-${rangeFrom}-${rangeTo}.doc`;
        a.click();
        URL.revokeObjectURL(url);
      }
    },
    [rangeSummary, rangeFrom, rangeTo],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">Leads diario</h1>
          <p className="text-sm text-text-muted">Contador de leads por categoría y etapa</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setSelectedDate((d) => shiftDay(d, -1))} className="rounded-lg bg-surface px-3 py-1.5 text-sm text-text-primary hover:bg-surface-elevated">
            ← Anterior
          </button>
          <span className="min-w-[120px] text-center text-sm font-medium text-text-primary">{formatDate(selectedDate)}</span>
          <button onClick={() => setSelectedDate((d) => shiftDay(d, 1))} disabled={isToday} className="rounded-lg bg-surface px-3 py-1.5 text-sm text-text-primary hover:bg-surface-elevated disabled:opacity-40">
            Siguiente →
          </button>
          {!isToday && (
            <button onClick={() => setSelectedDate(todayLaPaz())} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent/90">
              Hoy
            </button>
          )}
        </div>
      </div>

      {eventos.isLoading && <p className="text-sm text-text-muted">Cargando...</p>}
      {eventos.isError && <p className="text-sm text-red-500">Error al cargar datos</p>}

      {/* ── KPI row ── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {ETAPAS.map((et) => (
          <KpiCard key={et} label={et} value={totals[et] ?? 0} />
        ))}
        <KpiCard label="Total" value={grandTotal} accent />
      </div>

      {/* ── Matrix table ── */}
      <div className="overflow-x-auto rounded-xl bg-card p-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="pb-3 pr-4 text-left font-medium text-text-muted">Categoría</th>
              {ETAPAS.map((et) => (
                <th key={et} className="pb-3 px-2 text-center font-medium text-text-muted">{et}</th>
              ))}
              <th className="pb-3 pl-2 text-center font-medium text-text-muted">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {CATEGORIAS.map((cat) => {
              const rowTotal = ETAPAS.reduce((s, et) => s + (matrix[cat]?.[et] ?? 0), 0);
              return (
                <tr key={cat} className="border-b border-border/50 last:border-0">
                  <td className="py-3 pr-4 font-medium text-text-primary">{displayCat(cat)}</td>
                  {ETAPAS.map((et) => {
                    const count = matrix[cat]?.[et] ?? 0;
                    return (
                      <td key={et} className="py-3 px-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <span className="min-w-[24px] text-text-primary font-medium">{count}</span>
                          <div className="flex gap-0.5">
                            <button onClick={() => registrar.mutate({ categoria: cat, etapa: et })} disabled={registrar.isPending} className="rounded bg-green-500/15 px-1.5 py-0.5 text-xs text-green-600 hover:bg-green-500/25 disabled:opacity-40" title="Agregar">+</button>
                            {count > 0 && (
                              <button onClick={() => handleUndo(cat, et)} disabled={borrar.isPending} className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-600 hover:bg-red-500/25 disabled:opacity-40" title="Deshacer último">−</button>
                            )}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                  <td className="py-3 pl-2 text-center font-semibold text-text-primary">{rowTotal}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border">
              <td className="pt-3 pr-4 font-semibold text-text-primary">Total</td>
              {ETAPAS.map((et) => (
                <td key={et} className="pt-3 px-2 text-center font-semibold text-text-primary">{totals[et] ?? 0}</td>
              ))}
              <td className="pt-3 pl-2 text-center font-bold text-accent">{grandTotal}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* ── Recent events log ── */}
      {eventos.data?.data && eventos.data.data.length > 0 && (
        <div className="rounded-xl bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold text-text-primary">Últimos registros del día ({eventos.data.data.length})</h2>
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {[...eventos.data.data]
              .sort((a, b) => b.id - a.id)
              .slice(0, 20)
              .map((ev) => (
                <div key={ev.id} className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs hover:bg-surface">
                  <span className="text-text-muted">{new Date(ev.created_at).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="font-medium text-text-primary">{displayCat(ev.categoria)} → {ev.etapa}</span>
                  <span className="text-text-muted">{ev.registrado_por}</span>
                  <button onClick={() => borrar.mutate(ev.id)} className="rounded px-1.5 py-0.5 text-red-500 hover:bg-red-500/10" title="Borrar">✕</button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ── Resumen del período ── */}
      <div className="rounded-xl bg-card p-6">
        <h2 className="mb-1 text-lg font-semibold text-text-primary">Resumen del período</h2>
        <div className="mb-4 flex flex-wrap items-center gap-4">
          <label className="text-sm text-text-muted">
            Desde
            <input type="date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className="ml-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text-primary" />
          </label>
          <label className="text-sm text-text-muted">
            Hasta
            <input type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} className="ml-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text-primary" />
          </label>
        </div>

        {rangeData.isLoading && <p className="text-sm text-text-muted">Cargando resumen...</p>}

        {!rangeData.isLoading && (
          <>
            {/* Big KPI */}
            <div className="mb-6">
              <span className="text-5xl font-bold text-text-primary">{rangeSummary.total.citas}</span>
              <span className="ml-3 text-lg text-text-muted">citas cerradas</span>
              <p className="text-sm text-text-muted">
                {pct(rangeSummary.total.citas, rangeSummary.total.leads)}% de {rangeSummary.total.leads} leads
              </p>
            </div>

            {/* Funnel bars */}
            <div className="mb-6 space-y-4">
              {[
                { label: "Leads", value: rangeSummary.total.leads, sub: "Punto de partida" },
                { label: "Interacciones", value: rangeSummary.total.interacciones, sub: `${pct(rangeSummary.total.interacciones, rangeSummary.total.leads)}% de leads` },
                { label: "Ofrecimientos", value: rangeSummary.total.ofrecimientos, sub: `${pct(rangeSummary.total.ofrecimientos, rangeSummary.total.interacciones)}% de interacciones` },
                { label: "Citas", value: rangeSummary.total.citas, sub: `${pct(rangeSummary.total.citas, rangeSummary.total.ofrecimientos)}% de ofrecimientos` },
              ].map((item) => (
                <div key={item.label}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-sm font-medium text-text-primary">{item.label}</span>
                    <span className="text-lg font-semibold text-text-primary">{item.value}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-surface">
                    <div className="h-2.5 rounded-full bg-accent transition-all" style={{ width: `${Math.max((item.value / Math.max(rangeSummary.total.leads, 1)) * 100, item.value > 0 ? 2 : 0)}%` }} />
                  </div>
                  <p className="mt-0.5 text-xs text-text-muted">{item.sub}</p>
                </div>
              ))}
            </div>

            {/* Summary table by category */}
            <div className="mb-6 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-2 pr-4 text-left font-medium text-text-muted">Categoría</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Leads</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Interac.</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Ofrec.</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Citas</th>
                    <th className="pb-2 pl-2 text-center font-medium text-text-muted">Leads→Citas</th>
                  </tr>
                </thead>
                <tbody>
                  {CATEGORIAS.map((cat) => {
                    const c = rangeSummary.byCategory[cat];
                    return (
                      <tr key={cat} className="border-b border-border/50 last:border-0">
                        <td className="py-2 pr-4 font-medium text-text-primary">{displayCat(cat)}</td>
                        <td className="py-2 px-2 text-center text-text-primary">{c.leads}</td>
                        <td className="py-2 px-2 text-center text-text-primary">{c.interacciones}</td>
                        <td className="py-2 px-2 text-center text-text-primary">{c.ofrecimientos}</td>
                        <td className="py-2 px-2 text-center text-text-primary">{c.citas}</td>
                        <td className="py-2 pl-2 text-center font-medium text-text-primary">{pct(c.citas, c.leads)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border">
                    <td className="pt-2 pr-4 font-semibold text-text-primary">Total general</td>
                    <td className="pt-2 px-2 text-center font-semibold text-text-primary">{rangeSummary.total.leads}</td>
                    <td className="pt-2 px-2 text-center font-semibold text-text-primary">{rangeSummary.total.interacciones}</td>
                    <td className="pt-2 px-2 text-center font-semibold text-text-primary">{rangeSummary.total.ofrecimientos}</td>
                    <td className="pt-2 px-2 text-center font-semibold text-text-primary">{rangeSummary.total.citas}</td>
                    <td className="pt-2 pl-2 text-center font-bold text-accent">{pct(rangeSummary.total.citas, rangeSummary.total.leads)}%</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Conversion indicators */}
            <h3 className="mb-2 text-sm font-semibold text-text-primary">Indicadores de conversión</h3>
            <div className="space-y-1">
              {[
                { label: "Interacciones / Leads", num: rangeSummary.total.interacciones, den: rangeSummary.total.leads },
                { label: "Ofrecimientos / Interacciones", num: rangeSummary.total.ofrecimientos, den: rangeSummary.total.interacciones },
                { label: "Citas / Ofrecimientos", num: rangeSummary.total.citas, den: rangeSummary.total.ofrecimientos },
                { label: "Citas / Leads", num: rangeSummary.total.citas, den: rangeSummary.total.leads },
              ].map((ind) => (
                <div key={ind.label} className="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-surface">
                  <span className="text-sm text-text-primary">{ind.label}</span>
                  <span className="text-sm font-semibold text-text-primary">{pct(ind.num, ind.den)}%</span>
                  <span className="text-xs text-text-muted">{ind.num} de {ind.den}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ── Evolución ── */}
      <div className="rounded-xl bg-card p-6">
        <h2 className="mb-1 text-lg font-semibold text-text-primary">Evolución</h2>
        <p className="mb-4 text-sm text-text-muted">Historial día por día, semana por semana y mes por mes.</p>

        <div className="mb-3 flex gap-1">
          {(["diario", "semanal", "mensual"] as const).map((m) => (
            <button key={m} onClick={() => setViewMode(m)} className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${viewMode === m ? "bg-surface-elevated text-text-primary" : "text-text-muted hover:text-text-primary"}`}>
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>

        <div className="mb-2 flex flex-wrap gap-1">
          {["Todas", ...CATEGORIAS.map(displayCat)].map((c) => (
            <button key={c} onClick={() => setCatFilter(c)} className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${catFilter === c ? "bg-accent text-white" : "bg-surface text-text-muted hover:text-text-primary"}`}>
              {c}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap gap-1">
          {["Leads", "Interacciones", "Ofrecimientos", "Citas"].map((s) => (
            <button key={s} onClick={() => setStageFilter(s)} className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${stageFilter === s ? "bg-accent text-white" : "bg-surface text-text-muted hover:text-text-primary"}`}>
              {s}
            </button>
          ))}
        </div>

        {evoData.isLoading && <p className="text-sm text-text-muted">Cargando evolución...</p>}

        {!evoData.isLoading && evolution.periods.length > 0 && (
          <>
            {/* KPI cards */}
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs text-text-muted">Promedio por {viewMode === "diario" ? "día" : viewMode === "semanal" ? "semana" : "mes"}</p>
                <p className="text-2xl font-semibold text-text-primary">{evolution.kpis.avg.toFixed(1)}</p>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs text-text-muted">Mejor {viewMode === "diario" ? "día" : viewMode === "semanal" ? "semana" : "mes"}</p>
                <p className="text-2xl font-semibold text-text-primary">{evolution.kpis.best.value}</p>
                <p className="text-xs text-text-muted">{evolution.kpis.best.label}</p>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs text-text-muted">Leads → Citas</p>
                <p className="text-2xl font-semibold text-text-primary">{evolution.kpis.convRate.toFixed(2)}%</p>
              </div>
              <div className="rounded-xl bg-surface p-3">
                <p className="text-xs text-text-muted">Último período</p>
                <p className="text-2xl font-semibold text-text-primary">{evolution.kpis.last.value}</p>
                <p className="text-xs text-text-muted">
                  {evolution.kpis.last.label}
                  {typeof evolution.kpis.last.change === "number" && evolution.kpis.last.change !== 0 && (
                    <span className={evolution.kpis.last.change > 0 ? " text-green-600" : " text-red-500"}>
                      {" · "}{evolution.kpis.last.change > 0 ? "▲" : "▼"} {Math.abs(evolution.kpis.last.change).toFixed(1)}%
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Bar chart */}
            <div className="mb-4 overflow-x-auto">
              <div className="flex items-end gap-1" style={{ minWidth: Math.max(evolution.periods.length * 48, 300), height: 160 }}>
                {(() => {
                  const max = Math.max(...evolution.periods.map((p) => p.value), 1);
                  return evolution.periods.map((p) => (
                    <div key={p.key} className="flex flex-1 flex-col items-center gap-1">
                      <span className="text-[10px] text-text-muted">{p.value}</span>
                      <div className="w-full rounded-t bg-accent transition-all" style={{ height: `${(p.value / max) * 120}px`, minHeight: p.value > 0 ? 4 : 0 }} />
                      <span className="max-w-[50px] text-center text-[9px] leading-tight text-text-muted">{p.label.split(" – ")[0]}</span>
                    </div>
                  ));
                })()}
              </div>
            </div>

            {/* Evolution table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-2 pr-4 text-left font-medium text-text-muted">{viewMode === "diario" ? "Día" : viewMode === "semanal" ? "Semana" : "Mes"}</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Leads</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Interac.</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Ofrec.</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">Citas</th>
                    <th className="pb-2 px-2 text-center font-medium text-text-muted">L→C</th>
                    <th className="pb-2 pl-2 text-center font-medium text-text-muted">vs anterior</th>
                  </tr>
                </thead>
                <tbody>
                  {[...evolution.periods].reverse().map((p) => (
                    <tr key={p.key} className="border-b border-border/50 last:border-0">
                      <td className="py-2 pr-4 text-text-primary">{p.label}</td>
                      <td className="py-2 px-2 text-center text-text-primary">{p.leads}</td>
                      <td className="py-2 px-2 text-center text-text-primary">{p.interacciones || "—"}</td>
                      <td className="py-2 px-2 text-center text-text-primary">{p.ofrecimientos || "—"}</td>
                      <td className="py-2 px-2 text-center text-text-primary">{p.citas}</td>
                      <td className="py-2 px-2 text-center text-text-primary">{p.convRate.toFixed(2)}%</td>
                      <td className="py-2 pl-2 text-center">
                        {p.change !== null ? (
                          <span className={p.change > 0 ? "text-green-600" : p.change < 0 ? "text-red-500" : "text-text-muted"}>
                            {p.change > 0 ? "▲" : p.change < 0 ? "▼" : ""} {p.change !== 0 ? `${Math.abs(p.change).toFixed(1)}%` : "—"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {!evoData.isLoading && evolution.periods.length === 0 && <p className="text-sm text-text-muted">No hay datos históricos para mostrar.</p>}
      </div>

      {/* ── Reporte fin de mes ── */}
      <div className="rounded-xl bg-card p-6">
        <h2 className="mb-1 text-lg font-semibold text-text-primary">Reporte de fin de mes</h2>
        <p className="mb-4 text-sm text-text-muted">Usa el período elegido arriba. Incluye resumen, resultados por categoría, indicadores de conversión y detalle.</p>
        <div className="flex gap-3">
          <button onClick={() => generateReport("pdf")} className="rounded-lg bg-text-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            Guardar como PDF
          </button>
          <button onClick={() => generateReport("word")} className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:bg-surface-elevated">
            Descargar Word
          </button>
        </div>
      </div>
    </div>
  );
}

type EvoPeriod = {
  key: string;
  label: string;
  value: number;
  leads: number;
  interacciones: number;
  ofrecimientos: number;
  citas: number;
  convRate: number;
  change: number | null;
};

function KpiCard({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-card p-4">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`text-2xl font-semibold ${accent ? "text-accent" : "text-text-primary"}`}>{value}</p>
    </div>
  );
}
