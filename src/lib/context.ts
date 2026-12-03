import clients from "../../context/clients.json" with { type: "json" };
import creditas from "../../context/clients/creditas.md";
import elo from "../../context/clients/elo.md";
import mb from "../../context/clients/mercado-bitcoin.md";

interface ClientEntry {
  name: string;
  slug: string;
  slackChannels: string[];
  companyIds: string[];
}

const FILES: Record<string, string> = { creditas, elo, "mercado-bitcoin": mb };
const LIST = clients as ClientEntry[];

export function clientFromSlackChannel(channel: string): string {
  return LIST.find((c) => c.slackChannels.includes(channel))?.name ?? "desconhecido";
}

export function clientFromCompanyId(companyId: string): string {
  return LIST.find((c) => c.companyIds.includes(companyId))?.name ?? "desconhecido";
}

/** Only the file of the client in the case is loaded: the model gets the smallest useful context. */
export function clientContext(name: string): string {
  const entry = LIST.find((c) => c.name === name);
  return entry ? (FILES[entry.slug] ?? "") : "";
}

/** The client's workspace id in the product, when there is exactly one to choose. */
export function companyIdOf(name: string): string | undefined {
  const ids = LIST.find((c) => c.name === name)?.companyIds ?? [];
  return ids.length === 1 ? ids[0] : undefined;
}
