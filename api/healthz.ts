import type { VercelRequest, VercelResponse } from "@vercel/node";
import { HealthCheckResponse } from "@workspace/api-zod";

export default function handler(_req: VercelRequest, res: VercelResponse) {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.status(200).json(data);
}
