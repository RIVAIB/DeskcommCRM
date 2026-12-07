/**
 * MCP tools sobre /api/v1/leads-diario (módulo RIVAIB).
 *
 *  Read:
 *   - diario_get_summary
 *   - diario_get_evolution
 *  Write:
 *   - diario_register_lead
 */
import { z } from "zod";

import type { McpContext, McpToolDefinition } from "../types";

const ETAPAS_VALIDAS = ["Leads", "Interacciones", "Ofrecimiento de servicio", "Citas"] as const;
const CATEGORIAS_VALIDAS = ["Hernia", "Hernias 2", "Escoliosis", "Ninguno", "Antiguo"] as const;

function todayLaPaz(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/La_Paz" });
}

export const diarioGetSummary: McpToolDefinition = {
  name: "diario_get_summary",
  description:
    "Returns the daily lead count matrix (categories × stages) for a given date. " +
    "Defaults to today (America/La_Paz). Use to report how many leads were registered.",
  inputSchema: {
    fecha: z.string().optional().describe("YYYY-MM-DD date, defaults to today (La Paz)."),
  },
  category: "read",
  handler: async (args: { fecha?: string }, ctx: McpContext) => {
    const fecha = args.fecha ?? todayLaPaz();
    const desde = `${fecha}T00:00:00-04:00`;
    const hasta = `${fecha}T23:59:59.999-04:00`;

    const { data, error } = await ctx.supabase
      .from("lead_eventos")
      .select("categoria, etapa")
      .eq("organization_id", ctx.organizationId)
      .gte("created_at", desde)
      .lt("created_at", hasta);

    if (error) return { error: error.message };

    const matrix: Record<string, Record<string, number>> = {};
    for (const cat of CATEGORIAS_VALIDAS) {
      matrix[cat] = {};
      for (const et of ETAPAS_VALIDAS) matrix[cat][et] = 0;
    }
    for (const ev of data ?? []) {
      if (matrix[ev.categoria]?.[ev.etapa] !== undefined) {
        matrix[ev.categoria][ev.etapa]++;
      }
    }

    const totals: Record<string, number> = {};
    for (const et of ETAPAS_VALIDAS) {
      totals[et] = CATEGORIAS_VALIDAS.reduce((s, c) => s + matrix[c][et], 0);
    }

    return { fecha, matrix, totals };
  },
} as McpToolDefinition;

export const diarioRegisterLead: McpToolDefinition = {
  name: "diario_register_lead",
  description:
    "Register one lead event in the daily counter. Requires categoria and etapa. " +
    "Call this when you identify a new lead during a WhatsApp conversation.",
  inputSchema: {
    categoria: z.enum(CATEGORIAS_VALIDAS).describe("Lead category."),
    etapa: z.enum(ETAPAS_VALIDAS).describe("Pipeline stage."),
    nota: z.string().optional().describe("Optional note about the lead."),
  },
  category: "write",
  handler: async (
    args: { categoria: string; etapa: string; nota?: string },
    ctx: McpContext,
  ) => {
    const { data, error } = await ctx.supabase
      .from("lead_eventos")
      .insert({
        categoria: args.categoria,
        etapa: args.etapa,
        registrado_por: ctx.actor.name ?? ctx.actor.email ?? "agente-ia",
        nota: args.nota ?? null,
        organization_id: ctx.organizationId,
      })
      .select("id, created_at, categoria, etapa")
      .single();

    if (error) return { error: error.message };
    return { registrado: true, evento: data };
  },
} as McpToolDefinition;

export const diarioGetEvolution: McpToolDefinition = {
  name: "diario_get_evolution",
  description:
    "Returns the historical lead counts aggregated by date in a range. " +
    "Use to report trends (e.g. last 7 days, last 30 days).",
  inputSchema: {
    d1: z.string().describe("Start date YYYY-MM-DD."),
    d2: z.string().describe("End date YYYY-MM-DD."),
  },
  category: "read",
  handler: async (args: { d1: string; d2: string }, ctx: McpContext) => {
    const { data, error } = await ctx.supabase
      .from("lead_historico")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .gte("fecha", args.d1)
      .lte("fecha", args.d2)
      .order("fecha", { ascending: true });

    if (error) return { error: error.message };
    return { rango: { d1: args.d1, d2: args.d2 }, historico: data };
  },
} as McpToolDefinition;
