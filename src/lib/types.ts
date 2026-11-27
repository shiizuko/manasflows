export type Source = "slack" | "concierge";

/** Mirrors the columns of the painel resolutivo. */
export type Verdict = "duvida" | "ambiguo" | "existe" | "resolvido";

export type Action = "devolver" | "perguntar" | "assumir" | "enviar" | "encerrar" | "autorizar_deploy" | "avisar" | "reabrir";

/** Objective gates. The agent only acts when all pass; self-reported confidence is never a gate. */
export interface Gates {
  isBug: boolean;
  fixEnabled: boolean;
  checksPassed: boolean;
}

export interface SessionEvidence {
  sessionId: string;
  start: string;
  end: string;
  paths: string[];
  rageclicks: number;
  exceptions: number;
  replayUrl: string;
}

export interface Decision {
  at: string;
  by: string;
  action: Action;
  note?: string;
}

export interface RequestCase {
  /** `CASE#<id>`. The origin thread is the key of the case from intake to notification. */
  pk: string;
  id: string;
  source: Source;
  /** Slack `channel:thread_ts` or Concierge conversation id. Replies are posted here. */
  originRef: string;
  client: string;
  module?: string;
  requester: string;
  requesterEmail?: string;
  /** Untrusted input: only ever sent to a model call that has no tools and no secrets. */
  message: string;
  receivedAt: string;
  status: "aberto" | "aguardando_cliente" | "fechado";
  verdict?: Verdict;
  gates?: Gates;
  understood?: string;
  reason?: string;
  suggestedReply?: string;
  /** Which model produced the current triage, to track cost per case. */
  triageModel?: string;
  /** What the fast model said before the strong model took over; lets us measure how often they disagree. */
  firstPassKind?: string;
  session?: SessionEvidence;
  prUrl?: string;
  deploy?: "staging" | "prod";
  notified?: boolean;
  /** Last failure a person needs to know about (triage or delivery); cleared on the next success. */
  lastError?: string;
  /** Extra context a person gave when sending the case back to the agent. */
  humanNotes?: string[];
  /** Step Functions task token while the case waits for a person or for the fix workflow. */
  taskToken?: string;
  decisions: Decision[];
}
