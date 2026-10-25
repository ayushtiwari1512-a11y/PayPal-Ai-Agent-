
require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const { z } = require("zod");
const supabase = require("./supabase");

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

const applicationSchema = z.object({
  business_name: z.string().trim().min(2).max(200),
  legal_name: z.string().trim().min(2).max(200),
  contact_email: z.string().trim().email().max(254),
  paypal_merchant_email: z
    .string()
    .trim()
    .email()
    .max(254)
    .optional()
    .or(z.literal("")),
  purpose_declaration: z.string().trim().min(10).max(2000),
  purpose_confirmed: z.literal(true),
});

app.post("/api/applications", async (req, res) => {
  const parsed = applicationSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Please check the application details and purpose confirmation.",
    });
  }

  try {
    const input = parsed.data;

    const { data, error } = await supabase
      .from("merchant_applications")
      .insert({
        business_name: input.business_name,
        legal_name: input.legal_name,
        contact_email: input.contact_email,
        paypal_merchant_email: input.paypal_merchant_email || null,
        purpose_declaration: input.purpose_declaration,
        purpose_confirmed: input.purpose_confirmed,
        status: "pending_review",
        risk_label: "pending",
      })
      .select("id, status, created_at")
      .single();

    if (error) {
      console.error("Application save failed:", error.message);
      return res.status(500).json({
        error: "Could not save the application. Please try again.",
      });
    }

    await supabase.from("audit_events").insert({
      application_id: data.id,
      action: "application_submitted",
      details: { status: data.status },
    });

    return res.status(201).json({
      message: "Application submitted for review.",
      application: data,
    });
  } catch (error) {
    console.error("Application submission failed:", error.message);
    return res.status(500).json({
      error: "An unexpected error occurred.",
    });
  }
});

const clientDist = path.join(__dirname, "..", "client", "dist");
const indexFile = path.join(clientDist, "index.html");
const hasClient = fs.existsSync(indexFile);

if (hasClient) {
  app.use(express.static(clientDist));
}

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((req, res, next) => {
  const isPageRequest =
    (req.method === "GET" || req.method === "HEAD") &&
    !path.extname(req.path) &&
    req.accepts("html");

  if (hasClient && isPageRequest) {
    return res.sendFile(indexFile);
  }

  next();
});

const port = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`MerchantRelay server running on http://localhost:${port}`);
  });
}

module.exports = app;
