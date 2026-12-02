import { texts } from "./texts";
export type MessageInput = {
  kind: "READY" | "CALLED" | "RESULT" | "PLACE";
  athlete: string; category: string; mat: number | null; opponent: string; club: string;
  won?: boolean; place?: number | null; next?: { mat: number | null; opponent: string };
};
export function formatMessage(input: MessageInput): string {
  const heading = input.kind === "READY" ? texts.ready : input.kind === "CALLED" ? texts.mat : input.kind === "PLACE" ? texts.finished : input.won ? texts.win : texts.loss;
  const context = texts.bout(input.athlete, input.category, input.mat, input.opponent, input.club);
  const tail = input.kind === "PLACE" ? texts.place(input.place ?? null) : input.kind === "RESULT" ?
    input.next ? texts.next(input.next.mat, input.next.opponent) : "" : "";
  return [heading, context, tail].filter(Boolean).join("\n");
}
