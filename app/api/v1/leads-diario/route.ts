import { type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

import { ok, fail, noContent } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ETAPAS_VALIDAS = ["Leads", "Interacciones", "Ofrecimiento de servicio", "Citas"] as const;

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "leads_diario" });
  if (!authz.ok) return authz.response;

  const { org: activeOrg } = authz;
  const url = new URL(req.url);
  const supabase = await createClient();

  if (url.searchParams.has("historico")) {
    const d1 = url.searchParams.get("d1");
    const d2 = url.searchParams.get("d2");
    if (!d1 || !d2) return fail("validation_error", "d1 y d2 son requeridos", 400, { requestId });

    const { data, error } = await supabase
      .from("lead_historico")
      .select("*")
      .eq("organization_id", activeOrg.orgId)
      .gte("fecha", d1)
      .lte("fecha", d2)
      .order("fecha", { ascending: true });

    if (error) return fail("internal", error.message, 500, { requestId });
    return ok(data, { requestId });
  }

  const desde = url.searchParams.get("desde");
  const hasta = url.searchParams.get("hasta");
  if (!desde || !hasta) return fail("validation_error", "desde y hasta son requeridos", 400, { requestId });

  let query = supabase
    .from("lead_eventos")
    .select("id,created_at,categoria,etapa,registrado_por,nota")
    .eq("organization_id", activeOrg.orgId)
    .gte("created_at", desde)
    .lt("created_at", hasta)
    .order("created_at", { ascending: true });

  const limit = parseInt(url.searchParams.get("limit") ?? "5000", 10);
  const offset = parseInt(url.searchParams.get("offset") ?? "0", 10);
  query = query.range(offset, offset + limit - 1);

  const { data, error } = await query;
  if (error) return fail("internal", error.message, 500, { requestId });
  return ok(data, { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "leads_diario" });
  if (!authz.ok) return authz.response;

  const { user: authUser, org: activeOrg } = authz;
  const body = await req.json();

  const { categoria, etapa, nota } = body as {
    categoria?: string;
    etapa?: string;
    nota?: string;
  };

  if (!categoria || !etapa) {
    return fail("validation_error", "categoria y etapa son requeridos", 400, { requestId });
  }

  if (!ETAPAS_VALIDAS.includes(etapa as typeof ETAPAS_VALIDAS[number])) {
    return fail("validation_error", `etapa inválida: ${etapa}`, 400, { requestId });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lead_eventos")
    .insert({
      categoria,
      etapa,
      registrado_por: authUser.name ?? authUser.email ?? "sin nombre",
      nota: nota ?? null,
      organization_id: activeOrg.orgId,
    })
    .select("id,created_at,categoria,etapa,registrado_por")
    .single();

  if (error) return fail("internal", error.message, 500, { requestId });
  return ok(data, { requestId, status: 201 });
}

export async function DELETE(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "leads_diario" });
  if (!authz.ok) return authz.response;

  const { org: activeOrg } = authz;
  const url = new URL(req.url);
  const id = url.searchParams.get("id");

  if (!id) return fail("validation_error", "id es requerido", 400, { requestId });

  const supabase = await createClient();
  const { error } = await supabase
    .from("lead_eventos")
    .delete()
    .eq("id", parseInt(id, 10))
    .eq("organization_id", activeOrg.orgId);

  if (error) return fail("internal", error.message, 500, { requestId });
  return noContent(requestId);
}

export async function PUT(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "leads_diario" });
  if (!authz.ok) return authz.response;

  const { org: activeOrg } = authz;
  const url = new URL(req.url);

  if (!url.searchParams.has("historico")) {
    return fail("validation_error", "Solo soporta ?historico", 400, { requestId });
  }

  const body = await req.json();
  const rows = Array.isArray(body) ? body : [body];

  const toUpsert = rows.map((r: Record<string, unknown>) => ({
    fecha: r.fecha,
    categoria: r.categoria,
    organization_id: activeOrg.orgId,
    leads: r.leads ?? null,
    interacciones: r.interacciones ?? null,
    ofrecimientos: r.ofrecimientos ?? null,
    citas: r.citas ?? null,
    nota: r.nota ?? null,
    fuente: r.fuente ?? "Manual",
  }));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lead_historico")
    .upsert(toUpsert, { onConflict: "fecha,categoria,organization_id" })
    .select();

  if (error) return fail("internal", error.message, 500, { requestId });
  return ok(data, { requestId });
}
