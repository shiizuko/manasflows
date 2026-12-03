export type Source = "slack" | "concierge";

/** Mirrors the columns of the painel resolutivo. */
export type Verdict = "duvida" | "ambiguo" | "existe" | "resolvido";

export type Action = "nova_mensagem" | "devolver" | "perguntar" | "assumir" | "enviar" | "encerrar" | "autorizar_deploy" | "avisar" | "reabrir";

/** Objective gates. The agent only acts when all pass; self-reported confidence is never a gate. */
export interface Gates {
  isBug: boolean;
  fixEnabled: boolean;
  /** Set by the fix workflow's sensor: the new test fails without the fix and passes with it. */
  reproduced: boolean;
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
  /** Seconds between opening the case in the panel and deciding. Very fast, unedited decisions are the rubber-stamp signal. */
  seconds?: number;
  /** Whether the person changed the text the agent suggested before sending it. */
  edited?: boolean;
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
  /** Workspace of the request in the product, when known. Scopes every database read. */
  companyId?: string;
  /** What the read of the product database found, as given to the triage. */
  productFacts?: string;
  /** Each query the agent ran on the product database, for the person deciding to check. */
  dbReads?: { sql: string; rows: number; error?: string }[];
  /** First message of the request. Untrusted input: only ever sent to a model call with no secrets and no write tools; the one tool it meets reads the product database, which the database itself limits to the requester's company. */
  message: string;
  /** Every message of the same request, in order. People often describe one problem over several messages. */
  messages: { at: string; text: string }[];
  /** What the paused execution is waiting for; a new message only interrupts a wait for a person. */
  waitingFor?: "decisao" | "correcao";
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
  /** Why the sensor accepted or refused the reproduction. */
  reproduction?: string;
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
