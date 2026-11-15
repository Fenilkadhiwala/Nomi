import type { BuddyConfig } from "@/src/lib/buddy/buddy-schema";

export interface Buddy {
  id: number;
  userId: number;
  name: string | null;
  creatureType: string;
  appearanceSeed: string;
  config: BuddyConfig;
  level: number;
  xp: number;
  createdAt: string;
  updatedAt: string;
}

interface BuddyApiResponse {
  buddy: Buddy;
  message?: string;
}

async function parseBuddyResponse(
  response: Response,
): Promise<BuddyApiResponse> {
  const data: unknown = await response.json();

  if (!response.ok) {
    const error =
      data &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : data &&
            typeof data === "object" &&
            "error" in data &&
            typeof data.error === "string"
          ? data.error
          : "Unable to complete Buddy request.";

    throw new Error(error);
  }

  return data as BuddyApiResponse;
}

export async function getMyBuddy(): Promise<Buddy> {
  const response = await fetch("/api/buddy", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });

  const data = await parseBuddyResponse(response);

  return data.buddy;
}

export async function saveMyBuddy(config: BuddyConfig): Promise<Buddy> {
  const response = await fetch("/api/buddy", {
    method: "PATCH",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(config),
  });

  const data = await parseBuddyResponse(response);

  return data.buddy;
}
