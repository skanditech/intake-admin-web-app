import { NextRequest, NextResponse } from "next/server";

// Optional: restrict to certain hosts
const ALLOWLIST = [/\.se$/, /localhost/];

function isAllowed(url: URL) {
  return ALLOWLIST.some((r) => r.test(url.hostname));
}

export async function GET(req: NextRequest) {
  const target = req.nextUrl.searchParams.get("url");
  if (!target)
    return NextResponse.json({ error: "Missing url" }, { status: 400 });

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }

  if (!isAllowed(url)) {
    return NextResponse.json({ error: "Host not allowed" }, { status: 403 });
  }

  // Basic fetch; no credentials
  const upstream = await fetch(url.toString(), {
    method: "GET",
    headers: {
      // Present a normal browser UA to avoid bot blocks
      "user-agent": req.headers.get("user-agent") || "Mozilla/5.0",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    redirect: "follow",
  });

  // Only allow HTML (for the inspector)
  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return NextResponse.json({ error: "Non-HTML content" }, { status: 415 });
  }

  // Get the response body as text (automatically decompresses)
  const html = await upstream.text();

  // Build clean headers for iframe embedding
  const headers = new Headers();
  headers.set("content-type", contentType);
  headers.set("x-proxied-by", "admin-inspector");
  
  // Copy safe headers but exclude security/encoding headers that could cause issues
  for (const [key, value] of upstream.headers.entries()) {
    const lowerKey = key.toLowerCase();
    if (
      !lowerKey.startsWith("content-encoding") &&
      !lowerKey.startsWith("content-security-policy") &&
      !lowerKey.startsWith("x-frame-options") &&
      !lowerKey.startsWith("content-length") &&
      !lowerKey.startsWith("transfer-encoding")
    ) {
      headers.set(key, value);
    }
  }

  return new NextResponse(html, {
    status: upstream.status,
    headers,
  });
}

