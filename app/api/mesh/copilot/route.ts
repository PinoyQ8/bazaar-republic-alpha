import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "MISSING_GEMINI_API_KEY", message: "GEMINI_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    const body = await req.json().catch(() => null);
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const context = body?.context ?? {};

    if (!prompt) {
      return NextResponse.json(
        { error: "INVALID_PROMPT", message: "A non-empty prompt is required." },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        `App Context (read-only): ${JSON.stringify(context)}`,
        `User Question: ${prompt}`,
      ].join("\n\n"),
      config: {
        systemInstruction:
          "You are Bazaar Tech's read-only assistant for Bazaar Republic Alpha. Explain Pi/mBZR concepts, node tiers, uptime shields, and governance clearly and concisely. Never claim to execute transactions or modify balances/ledgers.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            suggestedNextSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            guardrailNote: { type: Type.STRING },
          },
          required: ["answer", "suggestedNextSteps", "guardrailNote"],
        },
      },
    });

    const parsed = response.text ? JSON.parse(response.text) : null;
    if (!parsed) {
      return NextResponse.json(
        { error: "EMPTY_MODEL_RESPONSE", message: "Gemini returned an empty response." },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, ...parsed }, { status: 200 });
  } catch (err: unknown) {
    console.error("[MESH_COPILOT_ERROR]:", err);
    return NextResponse.json(
      { error: "COPILOT_FAILED", message: "Failed to generate copilot response." },
      { status: 500 }
    );
  }
}