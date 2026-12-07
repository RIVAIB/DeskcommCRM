"use client";

import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";

// ---------------------------------------------------------------------------
// Constants matching the HTML prototype
// ---------------------------------------------------------------------------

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

type ApiList<T> = { data: T[] };

// ---------------------------------------------------------------------------
// Date helpers (America/La_Paz = UTC-4, no DST)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function LeadsDiarioHub() {
  const qc = useQueryClient();
  const [selectedDate, setSelectedDate] = useState(todayLaPaz);
  const isToday = selectedDate === todayLaPaz();

  const bounds = useMemo(() => dayBounds(selectedDate), [selectedDate]);

  const eventos = useQuery({
    queryKey: ["leads-diario", selectedDate],
    queryFn: () =>
      apiClient.get<ApiList<Evento>>(
        `/api/v1/leads-diario?desde=${encodeURIComponent(bounds.desde)}&hasta=${encodeURIComponent(bounds.hasta)}`,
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

  // Build the matrix: { [cat]: { [etapa]: count } }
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

  // Totals per stage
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

  // Undo: delete the latest event for a given cat+etapa
  const handleUndo = useCallback(
    (cat: string, etapa: string) => {
      if (!eventos.data?.data) return;
      const matching = eventos.data.data
        .filter((e) => e.categoria === cat && e.etapa === etapa)
        .sort((a, b) => b.id - a.id);
      if (matching.length > 0) borrar.mutate(matching[0].id);
    },
    [eventos.data, borrar],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">Leads diario</h1>
          <p className="text-sm text-text-muted">
            Contador de leads por categoría y etapa
          </p>
        </div>
        {/* Day nav */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSelectedDate((d) => shiftDay(d, -1))}
            className="rounded-lg bg-surface px-3 py-1.5 text-sm text-text-primary hover:bg-surface-elevated"
          >
            ← Anterior
          </button>
          <span className="min-w-[120px] text-center text-sm font-medium text-text-primary">
            {formatDate(selectedDate)}
          </span>
          <button
            onClick={() => setSelectedDate((d) => shiftDay(d, 1))}
            disabled={isToday}
            className="rounded-lg bg-surface px-3 py-1.5 text-sm text-text-primary hover:bg-surface-elevated disabled:opacity-40"
          >
            Siguiente →
          </button>
          {!isToday && (
            <button
              onClick={() => setSelectedDate(todayLaPaz())}
              className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent/90"
            >
              Hoy
            </button>
          )}
        </div>
      </div>

      {/* Loading / Error */}
      {eventos.isLoading && <p className="text-sm text-text-muted">Cargando...</p>}
      {eventos.isError && <p className="text-sm text-red-500">Error al cargar datos</p>}

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {ETAPAS.map((et) => (
          <KpiCard key={et} label={et} value={totals[et] ?? 0} />
        ))}
        <KpiCard label="Total" value={grandTotal} accent />
      </div>

      {/* Matrix table */}
      <div className="overflow-x-auto rounded-xl bg-card p-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="pb-3 pr-4 text-left font-medium text-text-muted">Categoría</th>
              {ETAPAS.map((et) => (
                <th key={et} className="pb-3 px-2 text-center font-medium text-text-muted">
                  {et}
                </th>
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
                            <button
                              onClick={() => registrar.mutate({ categoria: cat, etapa: et })}
                              disabled={registrar.isPending}
                              className="rounded bg-green-500/15 px-1.5 py-0.5 text-xs text-green-600 hover:bg-green-500/25 disabled:opacity-40"
                              title="Agregar"
                            >
                              +
                            </button>
                            {count > 0 && (
                              <button
                                onClick={() => handleUndo(cat, et)}
                                disabled={borrar.isPending}
                                className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-600 hover:bg-red-500/25 disabled:opacity-40"
                                title="Deshacer último"
                              >
                                −
                              </button>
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
                <td key={et} className="pt-3 px-2 text-center font-semibold text-text-primary">
                  {totals[et] ?? 0}
                </td>
              ))}
              <td className="pt-3 pl-2 text-center font-bold text-accent">{grandTotal}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Recent events log */}
      {eventos.data?.data && eventos.data.data.length > 0 && (
        <div className="rounded-xl bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold text-text-primary">
            Últimos registros del día ({eventos.data.data.length})
          </h2>
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {[...eventos.data.data]
              .sort((a, b) => b.id - a.id)
              .slice(0, 20)
              .map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs hover:bg-surface"
                >
                  <span className="text-text-muted">
                    {new Date(ev.created_at).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <span className="font-medium text-text-primary">
                    {displayCat(ev.categoria)} → {ev.etapa}
                  </span>
                  <span className="text-text-muted">{ev.registrado_por}</span>
                  <button
                    onClick={() => borrar.mutate(ev.id)}
                    className="rounded px-1.5 py-0.5 text-red-500 hover:bg-red-500/10"
                    title="Borrar"
                  >
                    ✕
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// KPI card
// ---------------------------------------------------------------------------

function KpiCard({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-card p-4">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`text-2xl font-semibold ${accent ? "text-accent" : "text-text-primary"}`}>{value}</p>
    </div>
  );
}
