export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/stats") {
      try {
        const result = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM contributors"
        ).first();

        return Response.json(
          { total: Number(result.total) },
          {
            headers: {
              "Cache-Control": "no-store"
            }
          }
        );
      } catch (error) {
        return Response.json(
          { error: "Database unavailable" },
          { status: 500 }
        );
      }
    }

    return env.ASSETS.fetch(request);
  }
};
