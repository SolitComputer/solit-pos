import Anthropic from "@anthropic-ai/sdk";
import { cariLaptopTool, butuhManusiaTool, runCariLaptop } from "./tools";
import { SYSTEM_PROMPT } from "./prompt";

const anthropic = new Anthropic(); // baca ANTHROPIC_API_KEY dari env

export type AiReplyResult =
  | { action: "reply"; text: string }
  | { action: "handoff"; reason: string };

type RiwayatItem = { role: "user" | "assistant"; text: string };

export async function balasOtomatisAI(params: {
  pesanTerbaru: string;
  riwayat?: RiwayatItem[];
}): Promise<AiReplyResult> {
  const messages: Anthropic.MessageParam[] = [
    ...(params.riwayat ?? []).map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: params.pesanTerbaru },
  ];

  for (let i = 0; i < 4; i++) {
    const res = await anthropic.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools: [cariLaptopTool, butuhManusiaTool],
      messages,
    });

    if (res.stop_reason === "tool_use") {
      messages.push({ role: "assistant", content: res.content });

      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const block of res.content) {
        if (block.type !== "tool_use") continue;

        if (block.name === "butuh_manusia") {
          const alasan = (block.input as { alasan?: string })?.alasan ?? "tidak disebutkan";
          return { action: "handoff", reason: alasan };
        }

        if (block.name === "cari_laptop") {
          const hasil = await runCariLaptop(block.input as any);
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: JSON.stringify(hasil),
          });
        }
      }

      messages.push({ role: "user", content: toolResults });
      continue;
    }

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();

    return { action: "reply", text: text || "Maaf kak, boleh diulang pertanyaannya? 🙏" };
  }

  return { action: "handoff", reason: "AI tidak bisa menyelesaikan otomatis" };
}