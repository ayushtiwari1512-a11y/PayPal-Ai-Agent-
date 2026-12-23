
require("dotenv").config();

const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { z } = require("zod");
const multer = require("multer");
const supabase = require("./supabase");
const { createCaseKey, hashCaseKey } = require("./caseKey");
const { analyzeApplicationDocuments } = require("./aiAnalysis");
const { answerCaseQuestion } = require("./caseCopilot");
const { answerMerchantQuestion } = require("./merchantCopilot");

const app = express();

app.use(express.json({ limit: "1mb" }));

const SESSION_COOKIE = "mr_reviewer_session";
const SESSION_DURATION_MS = 2 * 60 * 60 * 1000;
const STORAGE_BUCKET = "merchant-documents";
const MAX_FILE_SIZE = 2 * 1024 * 1024;

const documentFields = [
  { name: "gst_document", docType: "gst", maxCount: 1 },
  { name: "udyam_document", docType: "udyam", maxCount: 1 },
  { name: "shop_licence_document", docType: "shop_licence", maxCount: 1 },
  { name: "iec_document", docType: "iec", maxCount: 1 },
  { name: "other_documents", docType: "other", maxCount: 5 },
];

const uploadDocuments = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 9,
    fields: 20,
  },
  fileFilter(req, file, callback) {
    if (!["image/jpeg", "image/png", "application/pdf"].includes(file.mimetype)) {
      return callback(new Error("Only JPEG, PNG and PDF documents are allowed."));
    }
    callback(null, true);
  },
});
app.get("/api/health", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ok: true });
});

function safeEqual(first, second) {
  const firstHash = crypto.createHash("sha256").update(first).digest();
  const secondHash = crypto.createHash("sha256").update(second).digest();
  return crypto.timingSafeEqual(firstHash, secondHash);
}

function createReviewerToken() {
  const payload = String(Date.now() + SESSION_DURATION_MS);
  const signature = crypto
    .createHmac("sha256", process.env.SESSION_SECRET)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

function getReviewerToken(req) {
  const cookieHeader = req.headers.cookie || "";

  for (const part of cookieHeader.split(";")) {
    const [name, ...valueParts] = part.trim().split("=");

    if (name === SESSION_COOKIE) return valueParts.join("=");
  }

  return null;
}

function isValidReviewerToken(token) {
  if (!token || !process.env.SESSION_SECRET) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payload, suppliedSignature] = parts;
  const expiresAt = Number(payload);

  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac("sha256", process.env.SESSION_SECRET)
    .update(payload)
    .digest("base64url");

  return safeEqual(suppliedSignature, expectedSignature);
}

function requireReviewer(req, res, next) {
  res.set("Cache-Control", "no-store");

  if (!isValidReviewerToken(getReviewerToken(req))) {
    return res.status(401).json({ error: "Reviewer login required." });
  }

  next();
}

function setReviewerCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  res.set(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200${secure}`
  );
}

function clearReviewerCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  res.set(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`
  );
}

function isSameOrigin(req) {
  const origin = req.get("Origin");
  if (!origin) return true;

  try {
    const originUrl = new URL(origin);

    if (
      process.env.NODE_ENV !== "production" &&
      originUrl.origin === "http://localhost:5173"
    ) {
      return true;
    }

    return originUrl.host === req.get("host");
  } catch {
    return false;
  }
}

const applicationSchema = z.object({
  business_name: z.string().trim().min(2).max(200),
  legal_name: z.string().trim().min(2).max(200),
  contact_email: z.string().trim().email().max(254),
  business_type: z.string().trim().min(2).max(80),
  business_structure: z.enum(["individual","sole_proprietorship","partnership","llp","private_limited","public_limited"]),
  website_url: z.union([
    z.string().trim().url().max(2048).refine((value) => /^https?:\/\//i.test(value)),
    z.literal(""),
  ]).optional(),
  paypal_merchant_email: z.string().trim().email().max(254)
    .optional().or(z.literal("")),
  purpose_declaration: z.string().trim().min(10).max(2000),
  purpose_confirmed: z.preprocess(
    (value) => value === true || value === "true",
    z.literal(true)
  ),
});

const reviewerLoginSchema = z.object({
  passcode: z.string().min(1).max(256),
});

// --------------------------------------------------
// MERCHANT APPLICATION SUBMISSION
// --------------------------------------------------

app.post(
  "/api/applications",
  uploadDocuments.fields(
    documentFields.map((field) => ({
      name: field.name,
      maxCount: field.maxCount,
    }))
  ),
  async (req, res) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: "Request not allowed." });
    }

    const parsed = applicationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: "Please check the application details and purpose confirmation.",
      });
    }

    const files = req.files || {};

    try {
      const { rawKey, keyHash } = createCaseKey();

      const { data: applicationId, error } = await supabase.rpc(
        "create_application_with_audit",
        {
          p_application: parsed.data,
          p_case_key_hash: keyHash,
        }
      );

      if (error || !applicationId) {
        console.error("Application creation failed:", error?.message);
        return res.status(500).json({
          error: "Could not save the application. Please try again.",
        });
      }

      const uploadedPaths = [];
      const documentRows = [];
      let uploadError = null;

      for (const field of documentFields) {
        const fieldFiles = files[field.name] || [];
        for (const file of fieldFiles) {
          const extension = file.mimetype === "application/pdf" ? "pdf" : file.mimetype === "image/png" ? "png" : "jpg";
          const storagePath = applicationId + "/" + field.docType + "-" + crypto.randomUUID() + "." + extension;
          const { error: storageError } = await supabase.storage.from(STORAGE_BUCKET).upload(storagePath, file.buffer, { contentType: file.mimetype, cacheControl: "3600", upsert: false });
          if (storageError) { uploadError = storageError.message; break; }
          uploadedPaths.push(storagePath);
          documentRows.push({ application_id: applicationId, doc_type: field.docType, storage_path: storagePath, original_name: path.basename(file.originalname).slice(0, 255), mime_type: file.mimetype, size_bytes: file.size });
        }
        if (uploadError) break;
      }
      if (!uploadError && documentRows.length > 0) {
        const { error: metadataError } = await supabase
          .from("application_documents")
          .insert(documentRows);

        if (metadataError) uploadError = metadataError.message;
      }

      if (uploadError) {
        console.error("Document upload failed:", uploadError);

        if (uploadedPaths.length) {
          await supabase.storage.from(STORAGE_BUCKET).remove(uploadedPaths);
        }

        return res.status(201).json({
          message: "Application saved, but document upload did not complete.",
          upload_warning: true,
          application: { id: applicationId, status: "pending_review" },
          case_key: rawKey,
        });
      }

      return res.status(201).json({
        message: "Application and documents submitted for review.",
        application: { id: applicationId, status: "pending_review" },
        documents_uploaded: documentRows.length,
        case_key: rawKey,
      });
    } catch (error) {
      console.error("Application submission error:", error);
      return res.status(500).json({
        error: "An unexpected error occurred.",
      });
    }
  }
);

// --------------------------------------------------
app.post("/api/applications/replace-document", uploadDocuments.single("document"), async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  if (!req.file) {
    return res.status(400).json({ error: "Please upload the corrected document." });
  }

  const docType = req.body.doc_type;
 if (!['pan', 'gst', 'bank_proof', 'udyam', 'shop_licence', 'iec', 'other', 'pan_card', 'bank_statement', 'purpose_declaration', 'business_pan', 'partnership_deed'].includes(docType)) {
 return res.status(400).json({ error: 'Invalid document type.' });
 }

 let storagePath = null;
  let documentId = null;
  let previousDocument = null;
  let metadataUpdated = false;
  let documentInserted = false;

  try {
    const application = await getAuthorizedApplication(req);

    if (!application) {
      return res.status(404).json({ error: "Application could not be verified." });
    }

    if (application.status !== "changes_requested") {
      return res.status(409).json({ error: "This application is not awaiting corrected documents." });
    }

    const { data: latestDecision, error: latestDecisionError } = await supabase
 .from('reviewer_decisions')
 .select('requested_document,requested_documents')
 .eq('application_id', application.id)
 .eq('decision', 'changes_requested')
 .order('created_at', { ascending: false })
 .limit(1)
 .maybeSingle();

 if (latestDecisionError) throw latestDecisionError;
 const requestedDocuments = latestDecision?.requested_documents?.length ? latestDecision.requested_documents : latestDecision?.requested_document ? [latestDecision.requested_document] : [];
 if (!requestedDocuments.includes(docType)) {
 return res.status(403).json({ error: 'This document was not requested by the reviewer.' });
 }

    if (docType !== "other") {
      const { data: existingDocument, error: existingDocumentError } = await supabase
        .from("application_documents")
        .select("id, storage_path, original_name, mime_type, size_bytes")
        .eq("application_id", application.id)
        .eq("doc_type", docType)
        .maybeSingle();

      if (existingDocumentError) throw existingDocumentError;
      previousDocument = existingDocument || null;
      if (previousDocument) documentId = previousDocument.id;
    }

    const extension = req.file.mimetype === "application/pdf" ? "pdf" : req.file.mimetype === "image/png" ? "png" : "jpg";
    storagePath = `${application.id}/${docType}-${crypto.randomUUID()}.${extension}`;

    const { error: storageError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        cacheControl: "3600",
        upsert: false,
      });

    if (storageError) throw storageError;

    if (previousDocument) {
      const { error: metadataError } = await supabase
        .from("application_documents")
        .update({
          storage_path: storagePath,
          original_name: path.basename(req.file.originalname).slice(0, 255),
          mime_type: req.file.mimetype,
          size_bytes: req.file.size,
          created_at: new Date().toISOString(),
        })
        .eq("id", documentId);

      if (metadataError) throw metadataError;
      metadataUpdated = true;
    } else {
      const { data: newDocument, error: metadataError } = await supabase
        .from("application_documents")
        .insert({
          application_id: application.id,
          doc_type: docType,
          storage_path: storagePath,
          original_name: path.basename(req.file.originalname).slice(0, 255),
          mime_type: req.file.mimetype,
          size_bytes: req.file.size,
        })
        .select("id")
        .single();

      if (metadataError || !newDocument) throw metadataError || new Error("Could not save document metadata.");
      documentId = newDocument.id;
      documentInserted = true;
    }

    const { data: updatedStatus, error: auditError } = await supabase.rpc("record_document_replacement", {
      p_application_id: application.id,
      p_document_id: documentId,
      p_doc_type: docType,
    });

    if (auditError) throw auditError;

    if (previousDocument?.storage_path) {
      await supabase.storage.from(STORAGE_BUCKET).remove([previousDocument.storage_path]);
    }

    return res.json({
      status: updatedStatus || "changes_requested",
      message: updatedStatus === "pending_review" ? "All requested documents submitted for review." : "Document uploaded. Remaining requested documents are still pending.",
    });
  } catch (error) {
    if (metadataUpdated && previousDocument) {
      await supabase.from("application_documents")
        .update({
          storage_path: previousDocument.storage_path,
          original_name: previousDocument.original_name,
          mime_type: previousDocument.mime_type,
          size_bytes: previousDocument.size_bytes,
        })
        .eq("id", documentId);
    }
    if (documentInserted && documentId) {
      await supabase.from("application_documents").delete().eq("id", documentId);
    }
    if (storagePath) {
      await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    }

    console.error("Document replacement error:", error.message);
    return res.status(500).json({ error: "Could not submit the corrected document." });
  }
});

// --------------------------------------------------// MERCHANT STATUS CHECK
// --------------------------------------------------

app.post(
  "/api/applications/replace-documents",
  uploadDocuments.array("documents", 5),
  async (req, res) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: "Request not allowed." });
    }

    const files = req.files || [];
    if (!files.length || req.body.doc_type !== "other") {
      return res.status(400).json({ error: "Please select Other Documents files." });
    }

    const uploadedPaths = [];
    let insertedIds = [];

    try {
      const application = await getAuthorizedApplication(req);
      if (!application) {
        return res.status(404).json({ error: "Application could not be verified." });
      }

      if (application.status !== "changes_requested") {
        return res.status(409).json({ error: "Application is not awaiting documents." });
      }

      const { data: decision, error: decisionError } = await supabase
        .from("reviewer_decisions")
        .select("requested_document,requested_documents")
        .eq("application_id", application.id)
        .eq("decision", "changes_requested")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (decisionError) throw decisionError;

      const requested = decision?.requested_documents?.length
        ? decision.requested_documents
        : decision?.requested_document ? [decision.requested_document] : [];

      if (!requested.includes("other")) {
        return res.status(403).json({ error: "Other Documents were not requested." });
      }

      const rows = [];

      for (const file of files) {
        const extension = file.mimetype === "application/pdf" ? "pdf"
          : file.mimetype === "image/png" ? "png" : "jpg";
        const storagePath = `${application.id}/other-${crypto.randomUUID()}.${extension}`;

        const { error: storageError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(storagePath, file.buffer, {
            contentType: file.mimetype,
            cacheControl: "3600",
            upsert: false,
          });

        if (storageError) throw storageError;

        uploadedPaths.push(storagePath);
        rows.push({
          application_id: application.id,
          doc_type: "other",
          storage_path: storagePath,
          original_name: path.basename(file.originalname).slice(0, 255),
          mime_type: file.mimetype,
          size_bytes: file.size,
        });
      }

      const { data: saved, error: metadataError } = await supabase
        .from("application_documents")
        .insert(rows)
        .select("id");

      if (metadataError || !saved?.length) {
        throw metadataError || new Error("Document metadata was not saved.");
      }

      insertedIds = saved.map((item) => item.id);

      const { data: updatedStatus, error: auditError } = await supabase.rpc(
        "record_document_replacement",
        {
          p_application_id: application.id,
          p_document_id: insertedIds[0],
          p_doc_type: "other",
        }
      );

      if (auditError) throw auditError;

      return res.json({
        status: updatedStatus || "changes_requested",
        documents_uploaded: insertedIds.length,
        message: updatedStatus === "pending_review"
          ? "All requested documents submitted for review."
          : "Other Documents uploaded. Remaining requested documents are pending.",
      });
    } catch (error) {
      if (insertedIds.length) {
        await supabase.from("application_documents").delete().in("id", insertedIds);
      }
      if (uploadedPaths.length) {
        await supabase.storage.from(STORAGE_BUCKET).remove(uploadedPaths);
      }
      console.error("Multiple document upload failed:", error.message);
      return res.status(500).json({ error: "Could not upload the requested documents." });
    }
  }
);
app.get("/api/applications/status", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const keyHash = hashCaseKey(req.get("X-Case-Key"));

  if (!keyHash) {
    return res.status(404).json({
      error: "Application status could not be retrieved.",
    });
  }

  try {
    const { data, error } = await supabase
      .from("merchant_applications")
      .select("id,status,created_at")
      .eq("case_key_hash", keyHash)
      .maybeSingle();

    if (error) {
      console.error("Status lookup failed:", error.message);
      return res.status(500).json({
        error: "Could not retrieve application status.",
      });
    }

    if (!data) {
      return res.status(404).json({
        error: "Application status could not be retrieved.",
      });
    }

    const { data: decision, error: decisionError } = await supabase
      .from("reviewer_decisions")
      .select("decision,reason,created_at,requested_document,requested_documents")
      .eq("application_id", data.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (decisionError) {
      console.error("Status decision lookup failed:", decisionError.message);
      return res.status(500).json({
        error: "Could not retrieve application status.",
      });
    }

    const { data: payment, error: paymentError } = await supabase
      .from("payments")
      .select("status,updated_at")
      .eq("application_id", data.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (paymentError) {
      console.error("Status payment lookup failed:", paymentError.message);
      return res.status(500).json({
        error: "Could not retrieve application status.",
      });
    }

    const { data: uploadedDocuments, error: uploadedDocumentsError } = await supabase
      .from("application_documents")
      .select("id,doc_type,original_name,created_at")
      .eq("application_id", data.id)
      .order("created_at", { ascending: true });
    if (uploadedDocumentsError) throw uploadedDocumentsError;
    return res.json({
      application: {
        status: data.status,
        payment_status: payment?.status || null,
        created_at: data.created_at,
        reviewer_decision: decision?.decision || null,
        reviewer_reason: decision?.reason || null,
        requested_document: decision?.requested_document || null,
        requested_documents: decision?.requested_documents?.length ? decision.requested_documents : decision?.requested_document ? [decision.requested_document] : [],
        request_created_at: decision?.created_at || null,
        uploaded_documents: uploadedDocuments || [],
      },
    });
  } catch (error) {
    console.error("Status error:", error.message);
    return res.status(500).json({
      error: "Could not retrieve application status.",
    });
  }
});

// --------------------------------------------------
// REVIEWER LOGIN / SESSION / LOGOUT
// --------------------------------------------------

app.post("/api/reviewer/login", (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  const parsed = reviewerLoginSchema.safeParse(req.body);

  if (
    !parsed.success ||
    !process.env.REVIEWER_PASSCODE ||
    !process.env.SESSION_SECRET
  ) {
    return res.status(401).json({
      error: "Invalid reviewer credentials.",
    });
  }

  if (!safeEqual(parsed.data.passcode, process.env.REVIEWER_PASSCODE)) {
    return res.status(401).json({
      error: "Invalid reviewer credentials.",
    });
  }

  setReviewerCookie(res, createReviewerToken());
  return res.json({ authenticated: true });
});

app.get("/api/reviewer/session", requireReviewer, (req, res) => {
  return res.json({ authenticated: true });
});

app.post("/api/reviewer/logout", (req, res) => {
  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  clearReviewerCookie(res);
  return res.json({ authenticated: false });
});

// --------------------------------------------------
// REVIEWER APPLICATION QUEUE
// --------------------------------------------------

app.get("/api/reviewer/applications", requireReviewer, async (req, res) => {
  try {
    const { data: applications, error } = await supabase
      .from("merchant_applications")
      .select(
        "id,business_name,legal_name,contact_email,paypal_merchant_email,business_type,website_url,purpose_declaration,status,created_at,updated_at,ai_analysis,ai_analyzed_at"
      )
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Reviewer queue error:", error.message);
      return res.status(500).json({
        error: "Could not retrieve applications.",
      });
    }

    if (!applications || applications.length === 0) {
      return res.json({ applications: [] });
    }

    const applicationIds = applications.map((item) => item.id);

    const { data: documents, error: documentError } = await supabase
      .from("application_documents")
      .select("id,application_id,doc_type,original_name,mime_type,size_bytes,created_at")
      .in("application_id", applicationIds)
      .order("created_at", { ascending: true });

    if (documentError) {
      console.error("Reviewer documents error:", documentError.message);
      return res.status(500).json({
        error: "Could not retrieve application documents.",
      });
    }

    const documentsByApplication = new Map();

    for (const document of documents || []) {
      if (!documentsByApplication.has(document.application_id)) {
        documentsByApplication.set(document.application_id, []);
      }

      documentsByApplication.get(document.application_id).push({
        id: document.id,
        doc_type: document.doc_type,
        original_name: document.original_name,
        mime_type: document.mime_type,
        size_bytes: document.size_bytes,
        created_at: document.created_at,
      });
    }

    return res.json({
      applications: applications.map((application) => ({
        ...application,
        documents: documentsByApplication.get(application.id) || [],
      })),
    });
  } catch (error) {
    console.error("Reviewer queue exception:", error.message);
    return res.status(500).json({
      error: "Could not retrieve applications.",
    });
  }
});

// --------------------------------------------------
// SECURE REVIEWER DOCUMENT LINKS
// --------------------------------------------------

app.get(
  "/api/reviewer/documents/:documentId/url",
  requireReviewer,
  async (req, res) => {
    const documentId = z.string().uuid().safeParse(req.params.documentId);

    if (!documentId.success) {
      return res.status(400).json({ error: "Invalid document ID." });
    }

    try {
      const { data: document, error } = await supabase
        .from("application_documents")
        .select("id,storage_path")
        .eq("id", documentId.data)
        .maybeSingle();

      if (error || !document) {
        return res.status(404).json({ error: "Document not found." });
      }

      const { data, error: signedUrlError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(document.storage_path, 300);

      if (signedUrlError || !data?.signedUrl) {
        console.error("Signed URL error:", signedUrlError?.message);
        return res.status(500).json({
          error: "Could not generate a secure document link.",
        });
      }

      return res.json({ url: data.signedUrl });
    } catch (error) {
      console.error("Document link error:", error.message);
      return res.status(500).json({
        error: "Could not retrieve document.",
      });
    }
  }
);

// --------------------------------------------------
// REVIEWER AI DOCUMENT ANALYSIS
// --------------------------------------------------

app.post(
  "/api/reviewer/applications/:id/analyze",
  requireReviewer,
  async (req, res) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: "Request not allowed." });
    }

    const parsedId = z.string().uuid().safeParse(req.params.id);

    if (!parsedId.success) {
      return res.status(400).json({ error: "Invalid application ID." });
    }

    try {
      const { data: application, error } = await supabase
        .from("merchant_applications")
        .select("id,status,business_name,legal_name,purpose_declaration,purpose_confirmed")
        .eq("id", parsedId.data)
        .maybeSingle();

      if (error) {
        console.error("AI application lookup error:", error.message);
        return res.status(500).json({
          error: "Could not retrieve application.",
        });
      }

      if (!application) {
        return res.status(404).json({
          error: "Application not found.",
        });
      }


      const analysis = await analyzeApplicationDocuments(supabase, application.id, application);

      return res.json({
        message: "AI document analysis completed.",
        analysis,
      });
    } catch (error) {
      console.error("AI analysis error:", error, error.cause || "");
      return res.status(502).json({
        error: "AI analysis could not be completed. Please try again.",
      });
    }
  }
);
// --------------------------------------------------
// REVIEWER CASE COPILOT
// --------------------------------------------------

const caseQuestionSchema = z.object({
  question: z.string().trim().min(2).max(500),
});

app.post(
  "/api/reviewer/applications/:id/copilot",
  requireReviewer,
  async (req, res) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: "Request not allowed." });
    }

    const parsedId = z.string().uuid().safeParse(req.params.id);
    const parsedBody = caseQuestionSchema.safeParse(req.body);

    if (!parsedId.success || !parsedBody.success) {
      return res.status(400).json({
        error: "Please provide a valid case and question.",
      });
    }

    try {
      const { data: application, error } = await supabase
        .from("merchant_applications")
        .select("id")
        .eq("id", parsedId.data)
        .maybeSingle();

      if (error || !application) {
        return res.status(404).json({ error: "Application not found." });
      }

      const result = await answerCaseQuestion(
        supabase,
        application.id,
        parsedBody.data.question
      );

      return res.json(result);
    } catch (error) {
      console.error("Case Copilot error:", error.message);
      return res.status(502).json({
        error: "Case Copilot could not answer. Please try again.",
      });
    }
  }
);
// --------------------------------------------------
// HUMAN REVIEWER DECISION
// --------------------------------------------------

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  reason: z.string().trim().min(3).max(1000),
  requested_document: z.enum(['pan', 'gst', 'bank_proof', 'udyam', 'shop_licence', 'iec', 'other', 'pan_card', 'bank_statement', 'purpose_declaration', 'business_pan', 'partnership_deed']).nullable().optional(),
  requested_documents: z.array(z.enum(['pan', 'gst', 'bank_proof', 'udyam', 'shop_licence', 'iec', 'other', 'pan_card', 'bank_statement', 'purpose_declaration', 'business_pan', 'partnership_deed'])).min(1).max(10).nullable().optional(),
});

app.post(
  "/api/reviewer/applications/:id/decision",
  requireReviewer,
  async (req, res) => {
    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: "Request not allowed." });
    }

    const parsedId = z.string().uuid().safeParse(req.params.id);
    const parsedBody = decisionSchema.safeParse(req.body);
    if (!parsedId.success || !parsedBody.success) {
      console.error("REVIEWER VALIDATION DEBUG:", {
        applicationIdValid: parsedId.success,
        bodyIssues: parsedBody.success ? [] : parsedBody.error.issues.map(i => ({path:i.path.join("."),code:i.code,message:i.message})),
        decision: req.body?.decision,
        requestedDocument: req.body?.requested_document,
        reasonLength: typeof req.body?.reason === "string" ? req.body.reason.trim().length : null
      });
    }

    if (!parsedId.success || !parsedBody.success) {
      return res.status(400).json({
        error: "Please provide a valid decision and reason.",
      });
    }

    try {
      const { data, error } = await supabase.rpc(
        "record_reviewer_decision",
        {
          p_application_id: parsedId.data,
          p_decision: parsedBody.data.decision,
          p_reason: parsedBody.data.reason,
          p_requested_document: parsedBody.data.decision === 'changes_requested' ? (parsedBody.data.requested_documents?.length === 1 ? parsedBody.data.requested_documents[0] : parsedBody.data.requested_document ?? null) : null,
          p_requested_documents: parsedBody.data.decision === 'changes_requested' ? (parsedBody.data.requested_documents?.length ? parsedBody.data.requested_documents : parsedBody.data.requested_document ? [parsedBody.data.requested_document] : null) : null,
        }
      );

      if (error) {
        console.error("Reviewer decision error:", error.message);
        return res.status(409).json({
          error: "Could not record this decision. Refresh and try again.",
        });
      }

      return res.json({
        message: "Reviewer decision recorded successfully.",
        decision: parsedBody.data.decision,
        result: data,
      });
    } catch (error) {
      console.error("Decision exception:", error.message);
      return res.status(500).json({
        error: "Could not record reviewer decision.",
      });
    }
  }
);

 // --------------------------------------------------
// PAYPAL HELPERS
// --------------------------------------------------

async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const baseUrl = process.env.PAYPAL_BASE_URL;

  if (!clientId || !clientSecret || !baseUrl) {
    throw new Error("PayPal configuration is incomplete.");
  }

  const credentials = Buffer.from(
    `${clientId}:${clientSecret}`
  ).toString("base64");

  const response = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  const result = await response.json();

  if (!response.ok || !result.access_token) {
    throw new Error("PayPal authentication failed.");
  }

  return result.access_token;
}

async function paypalRequest(endpoint, token, options = {}) {
  const response = await fetch(
    `${process.env.PAYPAL_BASE_URL}${endpoint}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error("PayPal API error:", response.status, "endpoint:", endpoint, "name:", result.name || "unknown", "message:", result.message || "");
    throw new Error("PayPal request failed.");
  }

  return result;
}

async function getAuthorizedApplication(req) {
  const keyHash = hashCaseKey(req.get("X-Case-Key"));

  if (!keyHash) return null;

  const { data, error } = await supabase
    .from("merchant_applications")
    .select("id,status,business_name,legal_name,purpose_declaration,purpose_confirmed")
    .eq("case_key_hash", keyHash)
    .maybeSingle();

  if (error || !data) return null;

  return data;
}

// --------------------------------------------------
// CREATE PAYPAL SANDBOX ORDER — EXACTLY $1.00 USD
// --------------------------------------------------

app.post("/api/payments/create-order", async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  try {
    const application = await getAuthorizedApplication(req);

    if (!application) {
      return res.status(404).json({
        error: "Application could not be verified.",
      });
    }

    if (application.status !== "approved") {
      return res.status(403).json({
        error: "Reviewer approval is required before payment.",
      });
    }

    const { data, error } = await supabase.rpc("reserve_payment", {
      p_application_id: application.id,
      p_amount: 1.00,
      p_currency: "USD",
    });

    if (error || !data?.length) {
      console.error("Payment reservation error:", error?.message);
      return res.status(409).json({
        error: "Could not reserve the payment. Please try again.",
      });
    }

    const reservation = data[0];

    if (reservation.out_action === "already_paid") {
      return res.json({
        status: "already_paid",
        message: "This application has already been paid.",
      });
    }

    if (reservation.out_action === "in_progress" ||
        reservation.out_action === "pending") {
      return res.status(409).json({
        status: reservation.out_action,
        error: "A payment is already being processed.",
      });
    }

    if (!["create_order", "use_existing_order"].includes(
      reservation.out_action
    )) {
      return res.status(409).json({
        error: "Payment needs reconciliation before retrying.",
      });
    }

    const token = await getPayPalAccessToken();
    let order;

    if (reservation.out_action === "use_existing_order") {
      order = await paypalRequest(
        `/v2/checkout/orders/${encodeURIComponent(
          reservation.out_paypal_order_id
        )}`,
        token
      );
    } else {
      order = await paypalRequest("/v2/checkout/orders", token, {
        method: "POST",
        headers: {
          "PayPal-Request-Id": reservation.out_request_id,
        },
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [
            {
              reference_id: application.id,
              custom_id: application.id,
              description: "MerchantRelay application processing",
              amount: {
                currency_code: "USD",
                value: "1.00",
              },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                user_action: "PAY_NOW",
                return_url: `${process.env.APP_BASE_URL}/?payment=success`,
                cancel_url: `${process.env.APP_BASE_URL}/?payment=cancelled`,
              },
            },
          },
        }),
      });

      if (!order.id) {
        throw new Error("PayPal did not return an order ID.");
      }

      const { data: attachResult, error: attachError } =
        await supabase.rpc("attach_paypal_order", {
          p_payment_id: reservation.out_payment_id,
          p_order_id: order.id,
        });

      if (attachError) {
        console.error("PayPal order attachment failed:", attachError.message);
        return res.status(409).json({
          error: "Order created but could not be linked. Contact the reviewer.",
        });
      }
    }

    console.error("PayPal order link diagnostic:", JSON.stringify({
      orderId: order.id || null,
      status: order.status || null,
      links: Array.isArray(order.links)
        ? order.links.map((link) => ({
            rel: link.rel,
            hasHref: typeof link.href === "string"
          }))
        : null
    }));
    if (order.status === "APPROVED") {
      return res.json({
        status: "approved",
        order_id: order.id,
        amount: "1.00",
        currency: "USD",
      });
    }

    const approvalLink = order.links?.find(
      (link) => ["approve", "payer-action"].includes(link.rel)
    )?.href;

    if (!approvalLink) {
      return res.status(502).json({ error: "PayPal approval link missing. Debug: status=" + (order.status || "unknown") + "; links=" + (Array.isArray(order.links) ? order.links.map((link) => link.rel).join(",") : "none") + "; action=" + (reservation.out_action || "unknown") });
    }

    return res.json({
      status: "created",
      order_id: order.id,
      approval_url: approvalLink,
      amount: "1.00",
      currency: "USD",
    });
  } catch (error) {
    console.error("Payment order error:", error.message);
    return res.status(502).json({
      error: "Could not create the PayPal order. Please try again.",
    });
  }
});

// --------------------------------------------------
// CAPTURE PAYPAL PAYMENT — SERVER VERIFIED
// --------------------------------------------------

app.post("/api/payments/capture", async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  const parsed = z.object({
    order_id: z.string().min(1).max(100),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid PayPal order ID." });
  }

  try {
    const application = await getAuthorizedApplication(req);

    if (!application || application.status !== "approved") {
      return res.status(403).json({
        error: "Approved application and valid Case Key are required.",
      });
    }

    const { data: payment, error: paymentError } = await supabase
      .from("payments")
      .select("id,status,paypal_order_id")
      .eq("application_id", application.id)
      .eq("paypal_order_id", parsed.data.order_id)
      .maybeSingle();

    console.error("CAPTURE_LOOKUP:", JSON.stringify({
      applicationId: application.id,
      orderId: parsed.data.order_id,
      found: Boolean(payment),
      error: paymentError?.message || null
    }));

    if (paymentError || !payment) {
      return res.status(404).json({
        error: "Payment order could not be verified.",
      });
    }

    if (payment.status === "completed") {
      return res.json({
        status: "completed",
        message: "Payment already completed.",
      });
    }

    const { data: captureData, error: captureError } =
      await supabase.rpc("begin_payment_capture", {
        p_order_id: parsed.data.order_id,
      });

    if (captureError || !captureData?.length) {
      console.error("Capture reservation error:", captureError?.message);
      return res.status(409).json({
        error: "Could not start payment capture.",
      });
    }

    const captureReservation = captureData[0];
    const captureAction = captureReservation.out_result;

    if (captureAction === "already_completed") {
      return res.json({
        status: "completed",
        message: "Payment already completed.",
      });
    }

    if (["pending", "in_progress"].includes(captureAction)) {
      return res.status(202).json({
        status: captureAction,
        message: "Payment is still being processed.",
      });
    }

    if (!["proceed", "recover"].includes(captureAction)) {
      return res.status(409).json({
        status: captureAction,
        error: "Payment requires reconciliation.",
      });
    }

    const token = await getPayPalAccessToken();

    let order = await paypalRequest(
      `/v2/checkout/orders/${encodeURIComponent(parsed.data.order_id)}`,
      token
    );

    if (
      order.purchase_units?.[0]?.custom_id !== application.id ||
      order.purchase_units?.[0]?.amount?.currency_code !== "USD" ||
      order.purchase_units?.[0]?.amount?.value !== "1.00"
    ) {
      return res.status(409).json({
        error: "PayPal order details do not match this application.",
      });
    }

    if (order.status !== "COMPLETED") {
      order = await paypalRequest(
        `/v2/checkout/orders/${encodeURIComponent(parsed.data.order_id)}/capture`,
        token,
        {
          method: "POST",
          headers: {
            "PayPal-Request-Id":
              captureReservation.out_capture_request_id,
          },
          body: "{}",
        }
      );
    }

    const capture = order.purchase_units?.[0]?.payments?.captures?.[0];

    const captureId = capture?.id || "";
    const captureStatus = capture?.status || order.status || "UNKNOWN";

    const { data: recordedResult, error: recordError } =
      await supabase.rpc("record_capture_result", {
        p_order_id: parsed.data.order_id,
        p_capture_id: captureId,
        p_capture_status: captureStatus,
      });

    if (recordError) {
      console.error("Capture recording error:", recordError.message);
      return res.status(202).json({
        status: "needs_reconciliation",
        message: "PayPal responded, but payment recording needs verification.",
      });
    }

    if (recordedResult === "completed") {
      return res.json({
        status: "completed",
        message: "PayPal Sandbox payment verified successfully.",
        amount: "1.00",
        currency: "USD",
      });
    }

    return res.status(202).json({
      status: recordedResult || "needs_reconciliation",
      message: "Payment is not confirmed as completed yet.",
    });
  } catch (error) {
    console.error("Payment capture error:", error.message);
    return res.status(502).json({
      error: "Could not verify payment. Please check payment status before retrying.",
    });
  }
});

// --------------------------------------------------


const merchantCopilotRequestSchema = z.object({
  question: z.string().trim().min(2).max(500),
  business: z.object({
    business_name: z.string().trim().max(200).optional(),
    business_type: z.string().trim().max(80).optional(),
    business_structure: z.enum(["individual","sole_proprietorship","partnership","llp","private_limited","public_limited"]).optional(),
    website_url: z.union([
      z.string().trim().url().max(2048).refine((value) => /^https?:\/\//i.test(value)),
      z.literal(""),
    ]).optional(),
    purpose_declaration: z.string().trim().max(2000).optional(),
  }).strict(),
  history: z.array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().trim().min(1).max(1200),
    })
  ).max(8).optional(),
});

const merchantCopilotRateLimits = new Map();
const MERCHANT_COPILOT_WINDOW_MS = 10 * 60 * 1000;
const MERCHANT_COPILOT_MAX_REQUESTS = 10;

app.post("/api/merchant/copilot", async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isSameOrigin(req)) {
    return res.status(403).json({ error: "Request not allowed." });
  }

  const parsed = merchantCopilotRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Please check your business details and message.",
    });
  }

  const now = Date.now();
  const clientKey = req.ip || req.socket?.remoteAddress || "unknown";

  for (const [key, entry] of merchantCopilotRateLimits) {
    if (now >= entry.resetAt) merchantCopilotRateLimits.delete(key);
  }

  let limit = merchantCopilotRateLimits.get(clientKey);

  if (!limit || now >= limit.resetAt) {
    limit = { count: 0, resetAt: now + MERCHANT_COPILOT_WINDOW_MS };
  }

  if (limit.count >= MERCHANT_COPILOT_MAX_REQUESTS) {
    res.set("Retry-After", String(Math.ceil((limit.resetAt - now) / 1000)));
    return res.status(429).json({
      error: "Too many Copilot messages. Please try again later.",
    });
  }

  limit.count += 1;
  merchantCopilotRateLimits.set(clientKey, limit);

  try {
    const result = await answerMerchantQuestion({
      business: parsed.data.business,
      question: parsed.data.question,
      history: parsed.data.history || [],
    });

    return res.json(result);
  } catch (error) {
    console.error("Merchant Copilot error:", error.message);
    return res.status(502).json({
      error: "Merchant Copilot could not answer. Please try again.",
    });
  }
});

// FRONTEND STATIC FILES
// --------------------------------------------------

const clientDistPath = path.join(__dirname, "..", "client", "dist");

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
}

// --------------------------------------------------
// API NOT FOUND
// --------------------------------------------------

app.use("/api", (req, res) => {
  return res.status(404).json({
    error: "API endpoint not found.",
  });
});

// --------------------------------------------------
// FRONTEND ROUTING FALLBACK
// --------------------------------------------------

app.use((req, res, next) => {
  if (req.method !== "GET") return next();

  if (fs.existsSync(path.join(clientDistPath, "index.html"))) {
    return res.sendFile(path.join(clientDistPath, "index.html"));
  }

  return res.status(404).send("MerchantRelay frontend is not built yet.");
});

// --------------------------------------------------
// GLOBAL ERROR HANDLER
// --------------------------------------------------

app.use((error, req, res, next) => {
  console.error("Request error:", error.message);

  if (res.headersSent) return next(error);

  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      error:
        error.code === "LIMIT_FILE_SIZE"
          ? "Each document must be 2 MB or smaller."
          : "Document upload limit exceeded.",
    });
  }

  return res.status(400).json({
    error: error.message || "Request could not be processed.",
  });
});

// --------------------------------------------------
// SERVER START
// --------------------------------------------------

const port = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`MerchantRelay server running on port ${port}`);
  });
}

module.exports = app;
