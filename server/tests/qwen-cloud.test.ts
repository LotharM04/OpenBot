import { describe, expect, test } from "bun:test";
import { billingRefusal, providerName } from "../src/model-billing";
import {
  createModelCatalogue,
  modelSourceFor,
  modelsUrl,
  modelVendor,
} from "../src/model-catalogue";

const KEY = "sk-ws-not-a-real-key-0123456789";
const SINGAPORE =
  "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1";

/** Qwen Cloud as it answers today: no model listing on its OpenAI-compatible API. */
function qwenCloud() {
  const asked: string[] = [];
  const fetcher = (async (url: string | URL | Request) => {
    asked.push(String(url));
    return new Response(
      JSON.stringify({ error: { message: "Not Found", code: "NotFound" } }),
      { status: 404 },
    );
  }) as typeof fetch;
  return { fetcher, asked };
}

describe("Qwen Cloud", () => {
  test("every regional host, the bare host and the Token Plan are Qwen Cloud", () => {
    for (const host of [
      "ap-southeast-1",
      "us-east-1",
      "eu-central-1",
      "ap-northeast-1",
      "cn-hongkong",
      "cn-beijing",
      "token-plan",
    ])
      expect(
        modelSourceFor(
          { provider: "openai" },
          {
            OPENAI_BASE_URL: `https://${host}.maas.qwencloudapi.com/compatible-mode/v1`,
          },
        ),
      ).toBe("qwen");
    expect(
      modelSourceFor(
        { provider: "openai" },
        { OPENAI_BASE_URL: "https://maas.qwencloudapi.com/compatible-mode/v1" },
      ),
    ).toBe("qwen");
    // A look-alike is somebody's own gateway, not Qwen Cloud.
    expect(
      modelSourceFor(
        { provider: "openai" },
        { OPENAI_BASE_URL: "https://maas.qwencloudapi.com.example.net/v1" },
      ),
    ).toBe("gateway");
  });

  test("the listing is asked under the compatible-mode path", () => {
    expect(modelsUrl("openai", { OPENAI_BASE_URL: SINGAPORE })).toBe(
      `${SINGAPORE}/models`,
    );
  });

  test("with no listing, the picker still offers Qwen Cloud's tool-calling models", async () => {
    const { fetcher, asked } = qwenCloud();
    const catalogue = createModelCatalogue({
      model: { provider: "openai", defaultModel: "qwen3.7-plus", pinned: true },
      apiKey: async () => KEY,
      environment: { OPENAI_BASE_URL: SINGAPORE, BOT_MODEL: "qwen3.7-plus" },
      fetch: fetcher,
      capabilitiesUrl: null,
      log: () => undefined,
    });
    const read = await catalogue.read();
    expect(asked).toEqual([`${SINGAPORE}/models`]);
    expect(read.source).toBe("qwen");
    expect(read.default).toBe("qwen3.7-plus");
    expect(read.choosable).toBe(true);
    expect(read.models.map((model) => model.id)).toEqual([
      "qwen4-max",
      "qwen3.8-max",
      "qwen3.8-flash",
      "qwen3.7-plus",
    ]);
    expect(read.models[0]).toEqual({
      id: "qwen4-max",
      label: "Qwen4 Max",
      vendor: "qwen",
    });
    // No effort is sent to a model nothing says takes one.
    expect(read.models.every((model) => model.efforts === undefined)).toBe(
      true,
    );
  });

  test("a BOT_MODEL outside the built-in list stays offered and stays the default", async () => {
    const { fetcher } = qwenCloud();
    const catalogue = createModelCatalogue({
      model: { provider: "openai", defaultModel: "kimi-k3", pinned: true },
      apiKey: async () => KEY,
      environment: { OPENAI_BASE_URL: SINGAPORE, BOT_MODEL: "kimi-k3" },
      fetch: fetcher,
      capabilitiesUrl: null,
      log: () => undefined,
    });
    const read = await catalogue.read();
    expect(read.default).toBe("kimi-k3");
    expect(read.models[0]?.id).toBe("kimi-k3");
  });

  test("Qwen models are Qwen's", () => {
    expect(modelVendor("qwen4-max")).toBe("qwen");
  });

  test("an account in arrears is told as billing, by name", () => {
    expect(providerName("qwen")).toBe("Qwen Cloud");
    const refusal = billingRefusal(
      {
        statusCode: 400,
        responseBody: JSON.stringify({
          error: {
            code: "Arrearage",
            message:
              "Access denied, please make sure your account is in good standing.",
          },
        }),
      },
      providerName("qwen"),
    );
    expect(refusal?.name).toBe("ModelBillingError");
    expect(refusal?.message).toStartWith("Qwen Cloud didn't answer");
  });
});
