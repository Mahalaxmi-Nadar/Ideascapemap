import type { VercelRequest, VercelResponse } from "@vercel/node";
import { env } from "@huggingface/transformers";

// Vercel serverless functions can only write to /tmp.
// Set the transformers.js cache directory before any model is loaded
// so the ~25 MB ONNX weights for `Xenova/all-MiniLM-L6-v2` land in /tmp.
(env as unknown as { cacheDir: string }).cacheDir = "/tmp/transformers";

import { BuildGraphBody, BuildGraphResponse } from "@workspace/api-zod";
import { embedTexts } from "../artifacts/api-server/src/lib/embeddings";
import {
  similarityMatrix,
  buildEdges,
  kmeans,
  centralizedLayout,
  decentralizedLayout,
  distributedLayout,
  centralizedEdges,
  decentralizedEdges,
  distributedEdges,
  enrichNodes,
  makeTopology,
  type NodeEnrichment,
} from "../artifacts/api-server/src/lib/graph";
import { sentimentScore } from "../artifacts/api-server/src/lib/sentiment";
import {
  extractKeywords,
  topKeywords,
} from "../artifacts/api-server/src/lib/keywords";
import {
  emotionalTrend,
  computeTriggers,
  predictNextMood,
  moodSeries,
  repeatedThoughts,
  frequencyByEntry,
  type EnrichedEntry,
} from "../artifacts/api-server/src/lib/analysis";

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const parsed = BuildGraphBody.parse(req.body);

    const entries = [...parsed.entries]
      .filter((e) => e.text.trim().length > 0)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (entries.length < 2) {
      res.status(400).json({ error: "Need at least 2 non-empty entries" });
      return;
    }

    const threshold = parsed.threshold ?? 0.35;
    const k = Math.min(parsed.clusters ?? 3, entries.length);
    const texts = entries.map((e) => e.text.trim());

    const vectors = await embedTexts(texts);

    const sim = similarityMatrix(vectors);
    const labels = kmeans(vectors, k);

    const sentiments = texts.map((t) => sentimentScore(t));
    const { perEntry, global } = extractKeywords(texts);
    const freq = frequencyByEntry(sim, 0.6);
    const enriched: EnrichedEntry[] = entries.map((e, i) => ({
      text: e.text,
      date: e.date,
      timestamp: e.timestamp,
      mood: e.mood,
      energy: e.energy,
      stress: e.stress,
      sentiment: sentiments[i] ?? 0,
      keywords: perEntry[i] ?? new Set<string>(),
    }));

    const nodeEnrich: NodeEnrichment[] = entries.map((e, i) => ({
      mood: e.mood,
      energy: e.energy,
      stress: e.stress,
      sentiment: Math.round((sentiments[i] ?? 0) * 1000) / 1000,
      frequency: freq[i] ?? 1,
      timestamp: e.timestamp,
      date: e.date,
    }));

    const { edges: cEdges } = centralizedEdges(sim);
    const cNodes = enrichNodes(centralizedLayout(texts, sim, labels), nodeEnrich);
    const centralized = makeTopology("centralized", cNodes, cEdges);

    const dNodes = enrichNodes(decentralizedLayout(texts, labels, k), nodeEnrich);
    const dEdges = decentralizedEdges(sim, labels, threshold);
    const decentralized = makeTopology("decentralized", dNodes, dEdges);

    const distEdges = distributedEdges(sim, 3);
    const distNodes = enrichNodes(
      distributedLayout(texts, sim, labels, distEdges),
      nodeEnrich,
    );
    const thresholdEdges = buildEdges(sim, threshold);
    const mergedKeys = new Set(distEdges.map((e) => `${e.source}-${e.target}`));
    for (const e of thresholdEdges) {
      const key = `${e.source}-${e.target}`;
      if (!mergedKeys.has(key)) {
        distEdges.push(e);
        mergedKeys.add(key);
      }
    }
    const distributed = makeTopology("distributed", distNodes, distEdges);

    const dominant = topKeywords(global, 8);
    const trend = emotionalTrend(enriched);
    const triggers = computeTriggers(enriched, dominant);
    const predicted = predictNextMood(enriched, trend);
    const series = moodSeries(enriched);
    const repeats = repeatedThoughts(enriched, sim, 0.7);
    const startTimestamp = entries[0]?.timestamp ?? 0;
    const endTimestamp = entries[entries.length - 1]?.timestamp ?? 0;

    const insights = {
      dominantThemes: dominant,
      repeatedThoughts: repeats,
      triggers,
      emotionalTrend: trend,
      predictedNextMood: predicted,
      moodSeries: series,
      timeRange: { startTimestamp, endTimestamp },
    };

    const payload = BuildGraphResponse.parse({
      centralized,
      decentralized,
      distributed,
      insights,
    });
    res.status(200).json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unknown server error";
    res.status(500).json({ error: message });
  }
}
