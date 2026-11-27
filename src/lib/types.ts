export type Source = "slack" | "concierge";

/** Where the agent stopped, or that it acted. Mirrors the columns of the painel resolutivo. */
export type Verdict = "duvida" | "ambiguo" | "existe" | "resolvido";

/** Objective gates. The agent only acts when all three pass; self-reported confidence is never a gate. */
export interface Gates {
  isBug: boolean;
  reproduced: boolean;
  checksPassed: boolean;
}

export interface RequestCase {
  /** `CASE#<id>` — the origin thread is the key of the case from intake to notification. */
  pk: string;
  id: string;
  source: Source;
  /** Slack `channel:thread_ts` or Concierge conversation id. Replies are posted here. */
  originRef: string;
  client: string;
  module?: string;
  requester: string;
  /** Untrusted input: never interpolate into a prompt that also holds secrets or write tools. */
  message: string;
  receivedAt: string;
  verdict?: Verdict;
  gates?: Gates;
  understood?: string;
  reason?: string;
  prUrl?: string;
  deploy?: "staging" | "prod";
  /** Step Functions task token while the case waits for a person. */
  taskToken?: string;
  decisions: Decision[];
}

export interface Decision {
  at: string;
  by: string;
  action: "devolver" | "perguntar" | "assumir" | "enviar" | "encerrar" | "autorizar_deploy" | "avisar" | "reabrir";
  note?: string;
}
