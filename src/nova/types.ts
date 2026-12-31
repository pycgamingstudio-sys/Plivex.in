export type Block =
  | {type:'briefing';headline:string;points:{text:string;severity?:string;prompt:string}[]}
  | {type:'kpis';items:{label:string;value:string;delta?:string;tone?:'up'|'down';prompt?:string}[]}
  | {type:'insights';items:{title:string;summary:string;severity?:string;prompt?:string}[]}
  | {type:'actions';items:{label:string;prompt:string}[]}
  | {type:'chart';kind:'bar'|'line';title:string;labels:string[];values:number[];series?:{name:string;values:number[];color?:string}[]}
  | {type:'table';title?:string;columns:string[];rows:string[][]}
  | {type:'confirm';id:string;title:string;summary:[string,string][];sensitive?:boolean;actions?:unknown[];idempotencyKey?:string|null;confirmed?:boolean}
  | {type:'status';ok:boolean;text:string}
  | {type:'artifact';id:string;title:string;kind:'report'|'invoice'|'text';content:string};
export type Msg={id:string;role:'user'|'nova';text:string;blocks?:Block[];files?:string[];pending?:boolean;error?:string};
export type Chat={id:string;title:string;updatedAt:number;messages:Msg[];projectId?:string};
export type AgentWorkflow={id:string;workflow_type:string;status:string;current_step:number;version:number;deadline_at:string;checkpoint?:{steps?:Array<{id:string;type:string;inputRef:string;status:string}>;results?:Array<{stepId:string;type:string;summary:string;completedAt:number;metrics?:Record<string,number>;evidenceRefs?:unknown[]}>};created_at:string;updated_at:string};
export type Memory={id:string;text:string;revision?:string;editable?:boolean;scope?:string;projectId?:string};
export type Schedule={id:string;history?:{at:string;status:string}[];prompt:string;when:string;enabled:boolean;schedule_kind?:string;timezone?:string;metadata?:Record<string,unknown>;next_run_at?:string|null;approval_required?:boolean;last_status?:string};
export type Project={id:string;name:string};
export type Settings={voiceLang:string;autoSpeak:boolean};
export type Task={id:string;kind:string;severity:'high'|'normal';title:string;detail:string;prompt:string;phone?:string|null;waText?:string};
export type Hit={id:string;kind:'client'|'invoice'|'stock';title:string;sub:string;prompt:string};
export type Activity={id:string;at:string;kind:string;title:string;sub?:string};
export type SetupStep={key:string;label:string;done:boolean;prompt:string};
export type NovaEvent={type:'text';delta:string}|{type:'replace';text:string}|{type:'block';block:Block};
export interface NovaAdapter{countryCode?:string;isDemo?:boolean;listAgentWorkflows?():Promise<AgentWorkflow[]>;createAgentWorkflow?(workflow:{workflowType:string;steps:Array<{type:string;inputRef:string}>;idempotencyKey:string;deadlineMs?:number}):Promise<unknown>;getAgentWorkflow?(workflowId:string):Promise<{workflow:AgentWorkflow;events:unknown[]}>;runAgentWorkflow?(workflowId:string,expectedVersion:number):Promise<unknown>;cancelAgentWorkflow?(workflowId:string,expectedVersion:number):Promise<unknown>;approveAgentWorkflow?(workflowId:string,expectedVersion:number,approved:boolean):Promise<unknown>;submitFeedback?(input:{conversationId:string;messageId:string;feedback:"positive"|"negative";reasonCode?:"incorrect"|"incomplete"|"unclear"|"not_relevant"|"other"}):Promise<unknown>;stream(chatId:string,messages:Msg[],files:File[],signal:AbortSignal,projectId?:string):AsyncIterable<NovaEvent>;confirm(blockId:string,approve:boolean):Promise<{ok:boolean;text:string}>;overview():Promise<Block[]>;listChats():Promise<Chat[]>;getChat?(id:string):Promise<Chat|null>;searchMessages?(query:string):Promise<Array<{conversation_id:string;message_id:string;title:string;snippet:string}>>;saveChat(chat:Chat):Promise<void>;listMemory?():Promise<Memory[]>;saveMemory?(m:Memory):Promise<void>;deleteMemory?(id:string,revision?:string):Promise<void>;listSchedules?():Promise<Schedule[]>;saveSchedule?(s:Schedule):Promise<void>;deleteSchedule?(id:string):Promise<void>;listProjects?():Promise<Project[]>;saveProject?(p:Project):Promise<void>;tasks?():Promise<Task[]>;search?(q:string):Promise<Hit[]>;activity?():Promise<Activity[]>;setup?():Promise<SetupStep[]>;}
