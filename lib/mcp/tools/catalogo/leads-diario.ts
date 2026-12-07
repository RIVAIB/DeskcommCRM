/**
 * Capacidades de LEADS DIARIO — módulo opcional RIVAIB.
 *
 * `modulo: "leads_diario"`: con el módulo apagado, estas herramientas
 * desaparecen del agente, del cliente MCP externo y de la pantalla de
 * capacidades. Ver `deModuloDesligado` en `./index.ts`.
 */
import { declararTools } from "./tipos";

export const TOOLS_LEADS_DIARIO = declararTools([
  {
    name: "diario_get_summary",
    category: "read",
    rotulo: "Ver resumen diario de leads",
    explicacao:
      "Muestra la cantidad de leads registrados hoy (o en una fecha dada) por categoría y etapa, para que el asistente reporte cifras sin inventarlas.",
    oQueToca: "Contador diario de leads",
    risco: "seguro",
    pacotes: ["atender"],
    modulo: "leads_diario",
  },
  {
    name: "diario_register_lead",
    category: "write",
    rotulo: "Registrar un lead en el contador diario",
    explicacao:
      "Suma un registro al contador diario de leads con categoría y etapa, para que el asistente registre un contacto nuevo cuando atiende por WhatsApp.",
    oQueToca: "Contador diario de leads",
    risco: "atencao",
    pacotes: ["atender"],
    modulo: "leads_diario",
  },
  {
    name: "diario_get_evolution",
    category: "read",
    rotulo: "Ver evolución de leads por periodo",
    explicacao:
      "Muestra el histórico de leads por fecha en un rango dado, para que el asistente reporte tendencias sin inventar números.",
    oQueToca: "Histórico de leads",
    risco: "seguro",
    pacotes: ["atender"],
    modulo: "leads_diario",
  },
]);
