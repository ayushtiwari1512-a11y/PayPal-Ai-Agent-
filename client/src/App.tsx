
import { useEffect, useRef, useState } from "react";

type SubmissionResult = {
  message?: string;
  error?: string;
  upload_warning?: boolean;
  documents_uploaded?: number;
  case_key?: string;
  application?: { id: string; status: string };
};

type StatusResult = {
  error?: string;
  application?: { status: string; payment_status?: string | null; created_at: string; reviewer_decision?: string | null; reviewer_reason?: string | null; requested_document?: string | null; requested_documents?: string[]; request_created_at?: string | null; uploaded_documents?: { id: string; doc_type: string; original_name: string; created_at: string }[] };
};

type DocumentItem = {
  id: string;
  doc_type: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

type Application = {
  id: string;
  business_name: string;
  legal_name: string;
  contact_email: string;
  paypal_merchant_email?: string | null;
  business_type?: string | null;
  website_url?: string | null;
  purpose_declaration: string;
  status: string;
  created_at: string;
  updated_at: string;
  ai_analysis: unknown;
  ai_analyzed_at: string | null;
  documents: DocumentItem[];
};

type Decision = "approved" | "rejected" | "changes_requested";

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px",
  marginTop: "6px",
  marginBottom: "16px",
  border: "1px solid #CBD5E1",
  borderRadius: "8px",
  boxSizing: "border-box",
  fontSize: "15px",
};

const buttonStyle: React.CSSProperties = {
  padding: "12px 16px",
  border: 0,
  borderRadius: "8px",
  background: "#174EA6",
  color: "white",
  fontWeight: 700,
  cursor: "pointer",
};

export default function App() {
  const isReviewerRoute = window.location.pathname.replace(/\/+$/, "") === "/reviewer";
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [businessStructure, setBusinessStructure] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [merchantCopilotInput, setMerchantCopilotInput] = useState("");
  const [merchantCopilotMessages, setMerchantCopilotMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [merchantCopilotChecklist, setMerchantCopilotChecklist] = useState<Array<{ document: string; reason: string; priority: string }>>([]);
  const [merchantCopilotQuestions, setMerchantCopilotQuestions] = useState<string[]>([]);
  const [merchantCopilotLoading, setMerchantCopilotLoading] = useState(false);
  const [isRivaOpen, setIsRivaOpen] = useState(false);

  const [merchantCopilotError, setMerchantCopilotError] = useState("");
  const [legalName, setLegalName] = useState("");
  const [email, setEmail] = useState("");
  const [paypalEmail, setPaypalEmail] = useState("");
  const [gstFile, setGstFile] = useState<File | null>(null);
  const [udyamFile, setUdyamFile] = useState<File | null>(null);
  const [shopLicenceFile, setShopLicenceFile] = useState<File | null>(null);
  const [iecFile, setIecFile] = useState<File | null>(null);
  const [otherFiles, setOtherFiles] = useState<File[]>([]);
  const [purpose, setPurpose] = useState("");
  const [confirmed, setConfirmed] = useState(false);


  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [copied, setCopied] = useState(false);

  const [caseKey, setCaseKey] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusResult, setStatusResult] = useState<StatusResult | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [requestedFiles, setRequestedFiles] = useState<Record<string, File[]>>({});
  const [replacementLoading, setReplacementLoading] = useState(false);
  const [replacementMessage, setReplacementMessage] = useState("");
  const [replacementError, setReplacementError] = useState("");


  const [reviewerAuthenticated, setReviewerAuthenticated] = useState(false);
  const [reviewerPasscode, setReviewerPasscode] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [reviewerLoading, setReviewerLoading] = useState(false);
  const [reviewerError, setReviewerError] = useState("");
  const [reviewerMessage, setReviewerMessage] = useState("");
  const [applications, setApplications] = useState<Application[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  const [requestedDocument, setRequestedDocument] = useState<"" | "pan" | "gst" | "bank_proof" | "udyam" | "shop_licence" | "iec" | "other" | "pan_card" | "bank_statement" | "purpose_declaration">("");
  const [requestedDocuments, setRequestedDocuments] = useState<string[]>([]);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [aiAnalysisLoading, setAiAnalysisLoading] = useState(false);
  const [copilotQuestion, setCopilotQuestion] = useState('');
  const [copilotAnswer, setCopilotAnswer] = useState<{ answer: string; sources: string[]; confidence: string } | null>(null);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const copilotRequestId = useRef(0);

  useEffect(() => {
    copilotRequestId.current += 1;
    setCopilotQuestion('');
    setCopilotAnswer(null);
    setCopilotLoading(false);
  }, [selectedId]);

  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({});
  const [documentLoading, setDocumentLoading] = useState("");
  const [documentError, setDocumentError] = useState("");

  async function loadReviewerQueue() {
    setReviewerLoading(true);
    setReviewerError("");

    try {
      const response = await fetch("/api/reviewer/applications", {
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setReviewerAuthenticated(false);
        }
        throw new Error(data.error || "Could not load applications.");
      }

      const items: Application[] = data.applications || [];
      setApplications(items);

      if (selectedId && !items.some((item) => item.id === selectedId)) {
        setSelectedId("");
      }
    } catch (error) {
      setReviewerError(
        error instanceof Error ? error.message : "Could not load applications."
      );
    } finally {
      setReviewerLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    fetch("/api/reviewer/session", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return false;
        const data = await response.json();
        return data.authenticated === true;
      })
      .then((authenticated) => {
        if (active && authenticated) {
          setReviewerAuthenticated(true);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reviewerAuthenticated) {
      loadReviewerQueue();
    }
  }, [reviewerAuthenticated]);

  async function handleMerchantCopilotSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const question = merchantCopilotInput.trim();
    if (!question || merchantCopilotLoading) return;

    const history = merchantCopilotMessages.slice(-8);

    setMerchantCopilotMessages((previous) =>
      [...previous, { role: "user" as const, content: question }].slice(-10)
    );
    setMerchantCopilotInput("");
    setMerchantCopilotLoading(true);
    setMerchantCopilotError("");

    try {
      const response = await fetch("/api/merchant/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          business: {
            business_name: businessName.trim(),
            business_type: businessType.trim(),
            business_structure: businessStructure,
            website_url: websiteUrl.trim(),
            purpose_declaration: purpose.trim(),
          },
          question,
          history,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "RIVA could not answer.");
      }

      if (typeof data.answer !== "string") {
        throw new Error("RIVA returned an invalid response.");
      }

      setMerchantCopilotMessages((previous) =>
        [...previous, { role: "assistant" as const, content: data.answer }].slice(-10)
      );

      setMerchantCopilotChecklist(
        Array.isArray(data.checklist) ? data.checklist : []
      );

      setMerchantCopilotQuestions(
        Array.isArray(data.questions)
          ? data.questions.filter((item: unknown): item is string => typeof item === "string")
          : []
      );
    } catch (error) {
      setMerchantCopilotError(
        error instanceof Error ? error.message : "Could not connect to RIVA."
      );
    } finally {
      setMerchantCopilotLoading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;

    setLoading(true);
    setResult(null);
    setCopied(false);

    const files = [gstFile, udyamFile, shopLicenceFile, iecFile, ...otherFiles].filter((file): file is File => file !== null);
    if (files.some((file) => !["image/jpeg", "image/png", "application/pdf"].includes(file.type))) {
      setResult({ error: "Only JPEG, PNG and PDF documents are allowed." });
      setLoading(false);
      return;
    }
    if (files.some((file) => file.size > 2 * 1024 * 1024)) {
      setResult({ error: "Each document must be 2 MB or smaller." });
      setLoading(false);
      return;
    }
    try {
      const formData = new FormData();

      formData.append("business_name", businessName);
      formData.append("business_type", businessType);
      formData.append("business_structure", businessStructure);
      formData.append("website_url", websiteUrl);
      formData.append("legal_name", legalName);
      formData.append("contact_email", email);
      formData.append("paypal_merchant_email", paypalEmail);
      formData.append("purpose_declaration", purpose);
      formData.append("purpose_confirmed", String(confirmed));


      if (gstFile) formData.append("gst_document", gstFile);
      if (udyamFile) formData.append("udyam_document", udyamFile);
      if (shopLicenceFile) formData.append("shop_licence_document", shopLicenceFile);
      if (iecFile) formData.append("iec_document", iecFile);
      otherFiles.forEach((file) => formData.append("other_documents", file));

      const response = await fetch("/api/applications", {
        method: "POST",
        body: formData,
      });

      const data: SubmissionResult = await response.json();

      if (!response.ok) {
        setResult({
          error: data.error || "Submission failed.",
        });
        return;
      }

      setResult(data);
      form.reset();

      setBusinessName("");
      setBusinessType("");
      setBusinessStructure("");
      setWebsiteUrl("");
      setLegalName("");
      setEmail("");
      setPaypalEmail("");
      setPurpose("");
      setConfirmed(false);

      setGstFile(null);
      setUdyamFile(null);
      setShopLicenceFile(null);
      setIecFile(null);
      setOtherFiles([]);

    } catch {
      setResult({
        error: "Could not connect to the server. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function copyCaseKey() {
    if (!result?.case_key) return;

    try {
      await navigator.clipboard.writeText(result.case_key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const paymentReturnHandled = useRef(false);

  useEffect(() => {
    if (paymentReturnHandled.current) return;

    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get("payment");
    const orderId = params.get("token");

    if (paymentStatus !== "cancelled" && !orderId) return;

    paymentReturnHandled.current = true;

    window.history.replaceState(
      {},
      "",
      window.location.pathname + window.location.hash
    );

    if (paymentStatus === "cancelled") {
      sessionStorage.removeItem("merchantrelay_payment_case_key");
      setPaymentMessage("PayPal checkout was cancelled. No payment confirmation was received.");
      return;
    }

    const savedCaseKey = sessionStorage.getItem("merchantrelay_payment_case_key");

    if (!savedCaseKey || !orderId) {
      setPaymentError("Payment return details are missing. Please check your Case Key and contact the reviewer if needed.");
      return;
    }

    async function capturePayment() {
      setPaymentLoading(true);
      setPaymentError("");
      setPaymentMessage("Verifying your PayPal Sandbox payment...");

      try {
        const response = await fetch("/api/payments/capture", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Case-Key": savedCaseKey!,
          },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ order_id: orderId }),
        });

        const data = await response.json();

        if (!response.ok && response.status !== 202) {
          throw new Error(data.error || "Payment verification failed.");
        }

        setPaymentMessage(
          data.message || "Payment status: " + (data.status || "unknown")
        );
      } catch (error) {
        setPaymentError(
          error instanceof Error ? error.message : "Could not verify payment."
        );
        setPaymentMessage("");
      } finally {
        sessionStorage.removeItem("merchantrelay_payment_case_key");
        setPaymentLoading(false);
      }
    }

    void capturePayment();
  }, []);
  async function handlePayPalCheckout() {
    if (!caseKey.trim()) {
      setPaymentError("Please enter your Case Key first.");
      return;
    }

    setPaymentLoading(true);
    setPaymentError("");
    setPaymentMessage("");

    try {
      const response = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "X-Case-Key": caseKey.trim() },
        credentials: "same-origin",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not create PayPal order.");
      }

      if (data.status === "already_paid") {
        setPaymentMessage(data.message || "This application has already been paid.");
        setPaymentLoading(false);
        return;
      }

      if (data.status === "approved" && typeof data.order_id === "string") {
        const captureResponse = await fetch("/api/payments/capture", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Case-Key": caseKey.trim(),
          },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify({ order_id: data.order_id }),
        });

        const captureData = await captureResponse.json();

        if (!captureResponse.ok && captureResponse.status !== 202) {
          throw new Error(captureData.error || "Payment verification failed.");
        }

        setPaymentMessage(
          captureData.message || "Payment status: " + (captureData.status || "unknown")
        );
        setPaymentLoading(false);
        return;
      }

      if (typeof data.approval_url !== "string") {
        throw new Error("PayPal approval link missing.");
      }

      const approvalUrl = new URL(data.approval_url);
      const host = approvalUrl.hostname.toLowerCase();

      if (
        approvalUrl.protocol !== "https:" ||
        !(host === "paypal.com" || host.endsWith(".paypal.com"))
      ) {
        throw new Error("Invalid PayPal approval link.");
      }

      sessionStorage.setItem("merchantrelay_payment_case_key", caseKey.trim());
      window.location.assign(approvalUrl.toString());
    } catch (error) {
      setPaymentError(
        error instanceof Error ? error.message : "Could not start PayPal checkout."
      );
      setPaymentLoading(false);
    }
  }
  async function handleStatusCheck(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusLoading(true);
    setStatusResult(null);

    try {
      const response = await fetch("/api/applications/status", {
        headers: { "X-Case-Key": caseKey.trim() },
        cache: "no-store",
      });

      const data: StatusResult = await response.json();

      if (!response.ok) {
        setStatusResult({
          error: data.error || "Could not retrieve application status.",
        });
        return;
      }

      setStatusResult(data);
    } catch {
      setStatusResult({
        error: "Could not connect to the server. Please try again.",
      });
    } finally {
      setStatusLoading(false);
    }
  }

  async function handleRequestedDocumentUpload(docType: string) {
    const files = requestedFiles[docType] || [];
    if (!files.length) {
      setReplacementError("Please select the requested document.");
      return;
    }

    setReplacementLoading(true);
    setReplacementError("");
    setReplacementMessage("");

    try {
      const formData = new FormData();
      formData.append("doc_type", docType);
      const isOther = docType === "other";

      if (isOther) {
        files.forEach((file) => formData.append("documents", file));
      } else {
        formData.append("document", files[0]);
      }

      const response = await fetch(
        isOther ? "/api/applications/replace-documents" : "/api/applications/replace-document",
        {
          method: "POST",
          headers: { "X-Case-Key": caseKey.trim() },
          body: formData,
          cache: "no-store",
        }
      );

      const data = await response.json();
      if (!response.ok) {
        setReplacementError(data.error || "Could not upload requested document.");
        return;
      }

      setRequestedFiles((previous) => ({ ...previous, [docType]: [] }));
      setReplacementMessage(data.message || "Requested document uploaded.");

      const statusResponse = await fetch("/api/applications/status", {
        headers: { "X-Case-Key": caseKey.trim() },
        cache: "no-store",
      });
      if (statusResponse.ok) {
        const refreshed: StatusResult = await statusResponse.json();
        setStatusResult(refreshed);
      } else {
        setStatusResult((previous) =>
          previous?.application
            ? { ...previous, application: { ...previous.application, status: data.status || "changes_requested" } }
            : previous
        );
      }
    } catch {
      setReplacementError("Could not connect to the server. Please try again.");
    } finally {
      setReplacementLoading(false);
    }
  }
  async function handleReviewerLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginLoading(true);
    setReviewerError("");

    try {
      const response = await fetch("/api/reviewer/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: reviewerPasscode }),
      });

      const data = await response.json();

      if (!response.ok) {
        setReviewerError(data.error || "Reviewer login failed.");
        return;
      }

      setReviewerPasscode("");
      setReviewerAuthenticated(true);
      setReviewerMessage("Reviewer login successful.");
    } catch {
      setReviewerError("Could not connect to the server.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    try {
      const response = await fetch("/api/reviewer/logout", {
        method: "POST",
      });

      if (!response.ok) {
        setReviewerError("Could not log out. Please try again.");
        return;
      }

      setReviewerAuthenticated(false);
      setApplications([]);
      setSelectedId("");
      setDecisionReason("");
      setRequestedDocument("");
      setDocumentUrls({});
      setReviewerMessage("You have logged out.");
      setReviewerError("");
    } catch {
      setReviewerError("Could not connect to the server.");
    }
  }

  async function openDocument(doc: DocumentItem) {
    setDocumentLoading(doc.id);
    setDocumentError("");

    try {
      const response = await fetch(
        `/api/reviewer/documents/${encodeURIComponent(doc.id)}/url`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not open document.");
      }

      const signedUrl = data.url || data.signedUrl || data.signed_url;

      if (!signedUrl) {
        throw new Error("The server did not return a document link.");
      }

      setDocumentUrls((previous) => ({
        ...previous,
        [doc.id]: signedUrl,
      }));
    } catch (error) {
      setDocumentError(
        error instanceof Error ? error.message : "Could not open document."
      );
    } finally {
      setDocumentLoading("");
    }
  }

  async function handleAIAnalysis() {
    const selected = applications.find((item) => item.id === selectedId);

    if (!selected) return;

    setAiAnalysisLoading(true);
    setReviewerError("");
    setReviewerMessage("");

    try {
      const response = await fetch(
        `/api/reviewer/applications/${selected.id}/analyze`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "AI analysis failed.");
      }

      setReviewerMessage("AI document analysis completed.");
      await loadReviewerQueue();
    } catch (error) {
      setReviewerError(
        error instanceof Error
          ? error.message
          : "Could not complete AI analysis."
      );
    } finally {
      setAiAnalysisLoading(false);
    }
  }
  async function handleDecision(decision: Decision) {
    const selected = applications.find((item) => item.id === selectedId);

    if (!selected || decisionReason.trim().length < 3) {
      setReviewerError("Please enter a reason of at least 3 characters.");
      return;
    }

    if (decision === "changes_requested" && requestedDocuments.length === 0) {
      setReviewerError("Please select which document needs correction.");
      return;
    }

    const labels: Record<Decision, string> = {
      approved: "Approve",
      rejected: "Reject",
      changes_requested: "Request more information",
    };

    if (!window.confirm(`${labels[decision]} this application?`)) return;

    setDecisionLoading(true);
    setReviewerError("");
    setReviewerMessage("");

    try {
      const response = await fetch(
        `/api/reviewer/applications/${selected.id}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            reason: decisionReason.trim(),
            requested_document: decision === "changes_requested" && requestedDocuments.length === 1 ? requestedDocuments[0] : null,
            requested_documents: decision === "changes_requested" ? requestedDocuments : null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setReviewerError(data.error || "Could not record decision.");
        return;
      }

      setReviewerMessage(data.message || "Reviewer decision recorded.");
      setDecisionReason("");
      setRequestedDocument("");
      setRequestedDocuments([]);
      setSelectedId("");
      await loadReviewerQueue();
    } catch {
      setReviewerError("Could not connect to the server.");
    } finally {
      setDecisionLoading(false);
    }
  }

  async function askCaseCopilot() {
    const selected = applications.find((item) => item.id === selectedId);

    if (!selected || copilotQuestion.trim().length < 2) return;
    const requestId = ++copilotRequestId.current;

    setCopilotLoading(true);
    setCopilotAnswer(null);
    setReviewerError('');

    try {
      const response = await fetch('/api/reviewer/applications/' + selected.id + '/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ question: copilotQuestion.trim() }),
      });

      const data = await response.json();
      if (requestId !== copilotRequestId.current) return;
      if (!response.ok) throw new Error(data.error || 'Case Copilot failed.');

      setCopilotAnswer(data);
    } catch (error) {
      if (requestId === copilotRequestId.current) {
        setReviewerError(error instanceof Error ? error.message : 'Could not connect to Case Copilot.');
      }
    } finally {
      if (requestId === copilotRequestId.current) setCopilotLoading(false);
    }
  }
  const selectedApplication = applications.find(
    (item) => item.id === selectedId
  );

  return (
    <main

      style={{
        width: "100%",
        maxWidth: "100%",
        minHeight: "100vh",
        boxSizing: "border-box",
        margin: 0,
        padding: "32px max(18px, calc((100vw - 900px) / 2)) 110px",
        fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif",
        color: "#14233B",
        background: "#F3F6FC",
      }}
    >
      <style>{`
        @keyframes merchantRelayTicker {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .merchant-relay-ticker-track { animation: none !important; }
        }
      `}</style>
      <header style={{
        display: "flex", alignItems: "center", gap: "15px",
        maxWidth: "900px", margin: "0 auto 28px",
        padding: "20px 24px", background: "#0B1B35",
        borderRadius: "16px", boxShadow: "0 8px 24px rgba(11,27,53,0.16)",
      }}>
        <svg viewBox="0 0 52 52" width="52" height="52" role="img" aria-label="MerchantRelay logo">
          <rect x="2" y="2" width="48" height="48" rx="14" fill="#162F55" stroke="#315B91" />
          <path d="M11 18h10c5 0 5 8 10 8h10m-5-5 5 5-5 5" fill="none" stroke="#69A8FF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M41 34H31c-5 0-5-8-10-8H11m5-5-5 5 5 5" fill="none" stroke="#5CE1C6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <div>
          <div style={{ color: "#FFFFFF", fontSize: "25px", fontWeight: 800, letterSpacing: "-0.8px" }}>MerchantRelay</div>
          <div style={{ color: "#AFC5E5", fontSize: "12px", marginTop: "3px", letterSpacing: "1.2px" }}>AI-POWERED MERCHANT ONBOARDING</div>
        </div>
      </header>
      <nav aria-label="Screen navigation" style={{ display: "flex", justifyContent: "flex-end", gap: "16px", maxWidth: "900px", margin: "0 auto 20px" }}>
        {isReviewerRoute ? (
          <a href="/" style={{ color: "#174EA6", fontWeight: 700 }}>Merchant Screen</a>
        ) : (
          <a href="/reviewer" style={{ color: "#174EA6", fontWeight: 700 }}>Reviewer Login</a>
        )}
      </nav>
      {!isReviewerRoute && (
        <>
      <h1>Merchant Application</h1>
      <p style={{ color: "#596579", lineHeight: 1.6 }}>
        Submit your business details and payment purpose for reviewer
        assessment. Submission does not mean approval.
      </p>

      <form onSubmit={handleSubmit}>
        <label htmlFor="businessName">Business name *</label>
        <input
          id="businessName"
          required
          minLength={2}
          maxLength={200}
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          style={inputStyle}
        />

        <label htmlFor="businessType">Business type *</label>
        <select
          id="businessType"
          required
          value={businessType}
          onChange={(e) => setBusinessType(e.target.value)}
          style={inputStyle}
        >
          <option value="">Select your business type</option>
          <option value="Retail / E-commerce">Retail / E-commerce</option>
          <option value="Professional Services">Professional Services</option>
          <option value="Software / IT">Software / IT</option>
          <option value="Manufacturing">Manufacturing</option>
          <option value="Wholesale / Distribution">Wholesale / Distribution</option>
          <option value="Food / Hospitality">Food / Hospitality</option>
          <option value="Education">Education</option>
          <option value="Healthcare">Healthcare</option>
          <option value="Other">Other</option>
        </select>

        <label htmlFor="businessStructure">Legal business structure *</label>
        <select
          id="businessStructure"
          required
          value={businessStructure}
          onChange={(e) => setBusinessStructure(e.target.value)}
          style={inputStyle}
        >
          <option value="">Select your legal business structure</option>
          <option value="individual">Individual / Freelancer</option>
          <option value="sole_proprietorship">Sole Proprietorship</option>
          <option value="partnership">Partnership</option>
          <option value="llp">Limited Liability Partnership (LLP)</option>
          <option value="private_limited">Private Limited Company</option>
          <option value="public_limited">Public Limited Company</option>
        </select>
        <label htmlFor="websiteUrl">Business website URL (optional)</label>
        <input
          id="websiteUrl"
          type="url"
          maxLength={2048}
          value={websiteUrl}
          onChange={(e) => setWebsiteUrl(e.target.value)}
          placeholder="https://example.com"
          style={inputStyle}
        />
        <label htmlFor="legalName">Legal entity name *</label>
        <input
          id="legalName"
          required
          minLength={2}
          maxLength={200}
          value={legalName}
          onChange={(e) => setLegalName(e.target.value)}
          style={inputStyle}
        />

        <label htmlFor="email">Contact email *</label>
        <input
          id="email"
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />

        <label htmlFor="paypalEmail">PayPal merchant email (optional)</label>
        <input
          id="paypalEmail"
          type="email"
          maxLength={254}
          value={paypalEmail}
          onChange={(e) => setPaypalEmail(e.target.value)}
          style={inputStyle}
        />

        <h3>Upload Business Documents</h3>
        <p style={{ color: "#596579", fontSize: "13px", lineHeight: 1.5 }}>
          Upload available documents. All categories are optional. JPEG, PNG or PDF, maximum 2 MB per file.
        </p>
        <label htmlFor="gstFile">GST Certificate (optional)</label>
        <input id="gstFile" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setGstFile(e.target.files?.[0] || null)} style={inputStyle} />
        <label htmlFor="udyamFile">Udyam / Udyog Registration (optional)</label>
        <input id="udyamFile" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setUdyamFile(e.target.files?.[0] || null)} style={inputStyle} />
        <label htmlFor="shopLicenceFile">Shop & Establishment Licence (optional)</label>
        <input id="shopLicenceFile" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setShopLicenceFile(e.target.files?.[0] || null)} style={inputStyle} />
        <label htmlFor="iecFile">Import Export Code / IEC (where applicable)</label>
        <input id="iecFile" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setIecFile(e.target.files?.[0] || null)} style={inputStyle} />
        <label htmlFor="otherDocuments">Other Documents (up to 5 files)</label>
        <input id="otherDocuments" type="file" multiple accept="image/jpeg,image/png,application/pdf" onChange={(e) => { const selected = Array.from(e.target.files || []); const additions = selected.filter((file) => !otherFiles.some((existing) => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified)); if (otherFiles.length + additions.length > 5) { setResult({ error: "You can upload up to 5 other documents." }); e.target.value = ""; return; } setOtherFiles((previous) => [...previous, ...additions]); e.target.value = ""; }} style={inputStyle} />
        {otherFiles.length > 0 && (
          <div style={{ marginTop: 8, padding: 10, background: "#f8fafc", borderRadius: 8 }}>
            <strong>Selected documents ({otherFiles.length}/5)</strong>
            {otherFiles.map((file, index) => (
              <p key={`${file.name}-${file.size}-${index}`} style={{ margin: "6px 0", fontSize: "13px", color: "#475569" }}>
                {index + 1}. {file.name}
              </p>
            ))}
          </div>
        )}
        <label htmlFor="purpose">Purpose of payments *</label>
        <textarea
          id="purpose"
          required
          minLength={10}
          maxLength={2000}
          rows={5}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          placeholder="Describe what your business sells or provides and why you receive payments."
          style={{ ...inputStyle, resize: "vertical" }}
        />

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "10px",
            lineHeight: 1.5,
            marginBottom: "20px",
          }}
        >
          <input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            style={{ marginTop: "4px" }}
          />
          I confirm that the business and payment-purpose information provided
          is accurate to the best of my knowledge.
        </label>

        <button
          type="submit"
          disabled={loading}
          style={{
            ...buttonStyle,
            width: "100%",
            background: loading ? "#9ca3af" : "#2563eb",
          }}
        >
          {loading ? "Submitting..." : "Submit for Review"}
        </button>
      </form>

      <button type="button" aria-label="Open RIVA assistant" onClick={() => setIsRivaOpen(true)} style={{ display: isRivaOpen ? "none" : "flex", position: "fixed", right: "22px", bottom: "22px", zIndex: 1001, alignItems: "center", gap: "9px", padding: "14px 20px", border: "none", borderRadius: "999px", background: "#2563EB", color: "#FFFFFF", fontWeight: 700, fontSize: "15px", boxShadow: "0 8px 28px rgba(37, 99, 235, 0.35)", cursor: "pointer" }}>🤖 Ask RIVA</button>
      <section
        aria-labelledby="merchantCopilotTitle"
        style={{
          display: isRivaOpen ? "block" : "none",
          position: "fixed",
          top: "16px",
          right: "16px",
          bottom: "16px",
          width: "min(420px, calc(100vw - 32px))",
          boxSizing: "border-box",
          overflowY: "auto",
          zIndex: 1000,
          boxShadow: "0 20px 60px rgba(15, 23, 42, 0.25)",
          padding: "22px",
          border: "1px solid #BFDBFE",
          borderRadius: "14px",
          background: "#EFF6FF",
        }}
      >
        <button type="button" aria-label="Close RIVA assistant" onClick={() => setIsRivaOpen(false)} style={{ position: "absolute", top: "12px", right: "12px", width: "36px", height: "36px", border: "1px solid #CBD5E1", borderRadius: "50%", background: "#FFFFFF", cursor: "pointer", fontSize: "22px" }}>×</button>
        <h2 id="merchantCopilotTitle" style={{ marginTop: 0 }}>
          RIVA
        </h2>
        <p style={{ color: "#475569", lineHeight: 1.5 }}>
          Get help preparing your business information and documents.
          Ask questions about your merchant onboarding application.
        </p>

        <div
          role="log"
          aria-live="polite"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            maxHeight: "320px",
            overflowY: "auto",
            padding: "12px",
            background: "#FFFFFF",
            border: "1px solid #DBEAFE",
            borderRadius: "10px",
          }}
        >
          {merchantCopilotMessages.length === 0 ? (
            <p style={{ color: "#64748B", margin: 0 }}>
              Start by asking how to prepare your merchant application.
            </p>
          ) : (
            merchantCopilotMessages.map((message, index) => (
              <div
                key={`${message.role}-${index}`}
                style={{
                  alignSelf: message.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "90%",
                  padding: "10px 13px",
                  borderRadius: "10px",
                  background: message.role === "user" ? "#DBEAFE" : "#F1F5F9",
                }}
              >
                <strong>{message.role === "user" ? "You" : "RIVA"}</strong>
                <p style={{ whiteSpace: "pre-wrap", marginBottom: 0, lineHeight: 1.5 }}>
                  {message.content}
                </p>
              </div>
            ))
          )}

          {merchantCopilotLoading && (
            <p role="status">RIVA is thinking...</p>
          )}
        </div>

        {merchantCopilotChecklist.length > 0 && (
          <div style={{ marginTop: "18px" }}>
            <h3>Suggested document checklist</h3>
            <p style={{ color: "#64748B", fontSize: "13px" }}>
              These are AI-generated preparation suggestions, not official requirements.
            </p>
            {merchantCopilotChecklist.map((item, index) => (
              <div
                key={`${item.document}-${index}`}
                style={{
                  padding: "12px",
                  marginBottom: "8px",
                  background: "#FFFFFF",
                  border: "1px solid #DBEAFE",
                  borderRadius: "8px",
                }}
              >
                <strong>{item.document}</strong>
                <p style={{ marginBottom: 0 }}>{item.reason}</p>
                <small style={{ color: "#64748B" }}>
                  {item.priority}
                </small>
              </div>
            ))}
          </div>
        )}

        {merchantCopilotQuestions.length > 0 && (
          <div style={{ marginTop: "16px" }}>
            <strong>Suggested follow-up questions</strong>
            {merchantCopilotQuestions.map((question, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setMerchantCopilotInput(question)}
                style={{
                  display: "block",
                  width: "100%",
                  marginTop: "8px",
                  padding: "10px",
                  textAlign: "left",
                  border: "1px solid #BFDBFE",
                  borderRadius: "8px",
                  background: "#FFFFFF",
                  cursor: "pointer",
                }}
              >
                {question}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={handleMerchantCopilotSubmit}
          style={{ marginTop: "18px" }}
        >
          <label htmlFor="merchantCopilotInput">
            Ask RIVA
          </label>
          <textarea
            id="merchantCopilotInput"
            value={merchantCopilotInput}
            onChange={(event) => setMerchantCopilotInput(event.target.value)}
            placeholder="Example: What documents should I prepare for my business?"
            minLength={2}
            maxLength={500}
            rows={3}
            required
            style={{ ...inputStyle, resize: "vertical" }}
          />
          <button
            type="submit"
            disabled={merchantCopilotLoading || merchantCopilotInput.trim().length < 2}
            style={{
              ...buttonStyle,
              width: "100%",
              opacity: merchantCopilotLoading || merchantCopilotInput.trim().length < 2 ? 0.6 : 1,
            }}
          >
            {merchantCopilotLoading ? "Thinking..." : "Ask RIVA"}
          </button>
        </form>

        {merchantCopilotError && (
          <p role="alert" style={{ color: "#B91C1C" }}>
            {merchantCopilotError}
          </p>
        )}

        <p style={{ fontSize: "12px", color: "#64748B", lineHeight: 1.5 }}>
          AI suggestions are for application preparation only. They do not
          represent official verification or guarantee merchant approval.
        </p>
        <div style={{ marginTop: "14px", padding: "12px", background: "#EEF4FF", border: "1px solid #BFDBFE", borderRadius: "9px" }}>
          <strong>Need more help?</strong>
          <p style={{ margin: "5px 0" }}>Contact our customer support team:</p>
          <strong>support@merchantrelay.test</strong>
          <small style={{ display: "block", marginTop: "5px" }}>Demo support address — replace before production.</small>
        </div>
      </section>
      {result?.error && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {result.error}
        </p>
      )}

      {result?.upload_warning && (
        <p role="alert" style={{ color: "#b45309" }}>
          {result.message} Document upload needs attention. Do not submit
          another application yet.
        </p>
      )}

      {result?.application && (
        <section
          style={{
            marginTop: "24px",
            padding: "18px",
            border: "1px solid #bbf7d0",
            borderRadius: "8px",
            background: "#f0fdf4",
          }}
        >
          <h2>Application submitted</h2>
          <p>{result.message}</p>
          <p>
            <strong>Status:</strong> {result.application.status}
          </p>
          {typeof result.documents_uploaded === "number" && (
            <p>
              <strong>Documents uploaded:</strong>{" "}
              {result.documents_uploaded}
            </p>
          )}
          <p>
            <strong>Application ID:</strong>
          </p>
          <code style={{ overflowWrap: "anywhere" }}>
            {result.application.id}
          </code>

          {result.case_key && (
            <div style={{ marginTop: "20px" }}>
              <p>
                <strong>Your private Case Key</strong>
              </p>
              <p style={{ fontSize: "14px", lineHeight: 1.5 }}>
                Save this key securely. You need it to retrieve your
                application status. It will not be shown again after you leave
                this screen.
              </p>
              <code
                style={{
                  display: "block",
                  padding: "12px",
                  background: "#fff",
                  border: "1px solid #CBD5E1",
                  borderRadius: "6px",
                  overflowWrap: "anywhere",
                }}
              >
                {result.case_key}
              </code>
              <button
                type="button"
                onClick={copyCaseKey}
                style={{
                  ...buttonStyle,
                  marginTop: "10px",
                  background: "#2563eb",
                }}
              >
                {copied ? "Copied" : "Copy Case Key"}
              </button>
            </div>
          )}
        </section>
      )}

      <section
        style={{
          marginTop: "36px",
          padding: "20px",
          border: "1px solid #CBD5E1",
          borderRadius: "10px",
          background: "#f9fafb",
        }}
      >
        <h2>Check Application Status</h2>
        <p style={{ color: "#596579", lineHeight: 1.5 }}>
          Already submitted? Enter your private Case Key to check the latest
          status.
        </p>
        <form onSubmit={handleStatusCheck}>
          <label htmlFor="caseKey">Private Case Key</label>
          <input
            id="caseKey"
            type="password"
            required
            value={caseKey}
            onChange={(e) => {
              setCaseKey(e.target.value);
              setStatusResult(null);
            }}
            placeholder="Enter your Case Key"
            style={inputStyle}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={statusLoading || !caseKey.trim()}
            style={{ ...buttonStyle, width: "100%" }}
          >
            {statusLoading ? "Checking..." : "Check Status"}
          </button>
        </form>

        {statusResult?.error && (
          <p role="alert" style={{ color: "#b91c1c" }}>
            {statusResult.error}
          </p>
        )}
        {statusResult?.application && (
          <div
            style={{
              marginTop: "20px",
              padding: "16px",
              background: "#fff",
              border: "1px solid #CBD5E1",
              borderRadius: "8px",
            }}
          >
            <p>
              <strong>Current Status:</strong>{" "}
              {statusResult.application.status.replaceAll("_", " ")}
            </p>
            <p style={{ marginBottom: 0, color: "#596579" }}>
              <strong>Submitted:</strong>{" "}
              {new Date(
                statusResult.application.created_at
              ).toLocaleString()}
            </p>
            {statusResult.application.status === "approved" && statusResult.application.payment_status !== "completed" && (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #d1d5db" }}>
                <h3>Complete Payment</h3>
                <p style={{ color: "#596579" }}>Your application is approved. Complete the $1.00 USD PayPal Sandbox payment.</p>
                <button
                  type="button"
                  onClick={handlePayPalCheckout}
                  disabled={paymentLoading || !caseKey.trim()}
                  style={{ ...buttonStyle, width: "100%", background: "#0070ba" }}
                >
                  {paymentLoading ? "Redirecting to PayPal..." : "Pay $1.00 with PayPal"}
                </button>
                {paymentError && <p role="alert" style={{ color: "#b91c1c" }}>{paymentError}</p>}
                {paymentMessage && <p role="status" style={{ color: "#166534" }}>{paymentMessage}</p>}
              </div>
            )}
            {statusResult.application.status === "approved" && statusResult.application.payment_status === "completed" && (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #d1d5db" }}>
                <h3 style={{ color: "#166534" }}>Payment Completed</h3>
                <p style={{ color: "#166534", marginBottom: 0 }}>
                  Your $1.00 USD PayPal Sandbox payment has been successfully captured.
                </p>
              </div>
            )}
            {statusResult.application.reviewer_reason && (
              <p style={{ marginBottom: 0, marginTop: 12, color: "#9A3412" }}>
                <strong>Reviewer message:</strong>{" "}
                {statusResult.application.reviewer_reason}
              </p>
            )}            {statusResult.application.status === "changes_requested" && (
  <section style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #d1d5db" }}>
    <h3>Documents requested by reviewer</h3>
    <p style={{ color: "#596579" }}>Upload each requested document separately. Other Documents supports up to 5 files.</p>
    {(statusResult.application.requested_documents?.length
      ? statusResult.application.requested_documents
      : statusResult.application.requested_document
        ? [statusResult.application.requested_document]
        : []
    ).map((docType) => {
      const requestAt = Date.parse(statusResult.application?.request_created_at || "");
      const uploaded = (statusResult.application?.uploaded_documents || []).filter(
        (doc) => doc.doc_type === docType && requestAt > 0 && Date.parse(doc.created_at) > requestAt
      );
      const selected = requestedFiles[docType] || [];
      const complete = uploaded.length > 0;
      return (
        <div key={docType} style={{ margin: "12px 0", padding: 12, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8 }}>
          <strong>{docType.replace(/_/g, " ").toUpperCase()}</strong>
          {complete ? (
            <p style={{ color: "#166534" }}>Uploaded: {uploaded.map((doc) => doc.original_name).join(", ")}</p>
          ) : (
            <>
              <p style={{ color: "#b45309", fontSize: 13 }}>Pending upload</p>
              <input
                type="file"
                multiple={docType === "other"}
                accept="image/jpeg,image/png,application/pdf"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files || []);
                  if (docType === "other" && files.length > 5) {
                    setReplacementError("You can upload up to 5 Other Documents.");
                    event.currentTarget.value = "";
                    return;
                  }
                  if (files.some((file) => file.size > 2 * 1024 * 1024)) {
                    setReplacementError("Each document must be 2 MB or smaller.");
                    event.currentTarget.value = "";
                    return;
                  }
                  setRequestedFiles((previous) => ({ ...previous, [docType]: docType === "other" ? files : files.slice(0, 1) }));
                  setReplacementError("");
                  setReplacementMessage("");
                }}
                style={inputStyle}
              />
              {selected.length > 0 && <p style={{ fontSize: 13 }}>{selected.map((file) => file.name).join(", ")}</p>}
              <button
                type="button"
                onClick={() => void handleRequestedDocumentUpload(docType)}
                disabled={replacementLoading || selected.length === 0}
                style={{ ...buttonStyle, width: "100%", marginTop: 8, opacity: replacementLoading || selected.length === 0 ? 0.6 : 1 }}
              >
                {replacementLoading ? "Uploading..." : `Upload ${docType.replace(/_/g, " ")}`}
              </button>
            </>
          )}
        </div>
      );
    })}
    {replacementError && <p role="alert" style={{ color: "#b91c1c" }}>{replacementError}</p>}
    {replacementMessage && <p role="status" style={{ color: "#166534" }}>{replacementMessage}</p>}
  </section>
)}
          </div>
        )}
      </section>

      </>
      )}
      {isReviewerRoute && (
        <>
      <section
        style={{
          marginTop: "40px",
          padding: "22px",
          border: "1px solid #cbd5e1",
          borderRadius: "12px",
        }}
      >
        <h2 style={{ marginTop: 0 }}>Reviewer Portal</h2>
        <p style={{ color: "#596579", lineHeight: 1.5 }}>
          Authorized reviewers can assess applications and record human
          decisions. AI findings are advisory and do not approve or reject
          applications.
        </p>

        {!reviewerAuthenticated ? (
          <form onSubmit={handleReviewerLogin}>
            <label htmlFor="reviewerPasscode">Reviewer passcode</label>
            <input
              id="reviewerPasscode"
              type="password"
              required
              value={reviewerPasscode}
              onChange={(e) => setReviewerPasscode(e.target.value)}
              style={inputStyle}
              autoComplete="current-password"
            />
            <button
              type="submit"
              disabled={loginLoading}
              style={{
                ...buttonStyle,
                width: "100%",
                background: "#2563eb",
              }}
            >
              {loginLoading ? "Signing in..." : "Reviewer Login"}
            </button>
          </form>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
              }}
            >
              <p>
                <strong>Authenticated reviewer</strong>
              </p>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={loadReviewerQueue}
                  disabled={reviewerLoading}
                  style={buttonStyle}
                >
                  {reviewerLoading ? "Refreshing..." : "Refresh Queue"}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  style={{ ...buttonStyle, background: "#64748b" }}
                >
                  Logout
                </button>
              </div>
            </div>

            <h3>Applications awaiting review ({applications.length})</h3>

            {applications.length === 0 && !reviewerLoading && (
              <p style={{ color: "#596579" }}>
                No applications currently need review.
              </p>
            )}

            <div style={{ display: "grid", gap: "12px" }}>
              {applications.map((application) => (
                <button
                  key={application.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(application.id);
                    setDecisionReason("");
      setRequestedDocument("");
                    setDocumentError("");
                  }}
                  style={{
                    textAlign: "left",
                    padding: "16px",
                    borderRadius: "9px",
                    border: selectedId === application.id
                      ? "2px solid #60a5fa"
                      : `1px solid ${application.status === "approved" ? "#22c55e" : application.status === "rejected" ? "#ef4444" : application.status === "changes_requested" ? "#3b82f6" : "#f59e0b"}`,
                    borderLeft: `4px solid ${application.status === "approved" ? "#22c55e" : application.status === "rejected" ? "#ef4444" : application.status === "changes_requested" ? "#3b82f6" : "#f59e0b"}`,
                    background: selectedId === application.id
                      ? "#172338"
                      : application.status === "approved" ? "#10251d"
                      : application.status === "rejected" ? "#2a171b"
                      : application.status === "changes_requested" ? "#142338"
                      : "#292112",
                    cursor: "pointer",
                    color: "#e5e7eb",
                  }}
                >
                  <strong>{application.business_name}</strong>
                  <p style={{ margin: "6px 0" }}>{application.legal_name}</p>
                  <span style={{ fontSize: "13px", color: "#596579" }}>
                    {application.status.replaceAll("_", " ")} ·{" "}
                    {new Date(application.created_at).toLocaleString()}
                  </span>
                </button>
              ))}
            </div>

            {selectedApplication && (
              <div
                style={{
                  marginTop: "22px",
                  padding: "18px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "10px",
                  background: "#f8fafc",
                }}
              >
                <h3>Application details</h3>
                <p>
                  <strong>Business:</strong>{" "}
                  {selectedApplication.business_name}
                </p>
                <p>
                  <strong>Legal name:</strong>{" "}
                  {selectedApplication.legal_name}
                </p>
                <p>
                  <strong>Contact:</strong>{" "}
                  {selectedApplication.contact_email}
                </p>
                <p>
                  <strong>PayPal email:</strong>{" "}
                  {selectedApplication.paypal_merchant_email ||
                    "Not provided"}
                </p>
                <p>
                  <strong>Business type:</strong>{" "}
                  {selectedApplication.business_type || "Not provided"}
                </p>
                <p>
                  <strong>Website:</strong>{" "}
                  {selectedApplication.website_url ? (
                    <a href={selectedApplication.website_url} target="_blank" rel="noreferrer">
                      {selectedApplication.website_url}
                    </a>
                  ) : "Not provided"}
                </p>
                <p>
                  <strong>Status:</strong> {selectedApplication.status}
                </p>
                <p>
                  <strong>Payment purpose:</strong>
                </p>
                <p style={{ whiteSpace: "pre-wrap" }}>
                  {selectedApplication.purpose_declaration}
                </p>

                <h4>Submitted documents</h4>
                {selectedApplication.documents.length === 0 ? (
                  <p>No document metadata available.</p>
                ) : (
                  selectedApplication.documents.map((doc) => (
                    <div
                      key={doc.id}
                      style={{
                        padding: "10px",
                        marginBottom: "8px",
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: "6px",
                      }}
                    >
                      <strong>{doc.doc_type}</strong>
                      <p style={{ margin: "5px 0" }}>{doc.original_name}</p>
                      <span style={{ fontSize: "12px", color: "#64748b" }}>
                        {doc.mime_type} ·{" "}
                        {Math.round(doc.size_bytes / 1024)} KB
                      </span>

                      <div style={{ marginTop: "10px" }}>
                        {documentUrls[doc.id] ? (
                          <a
                            href={documentUrls[doc.id]}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              color: "#2563eb",
                              fontWeight: 700,
                              fontSize: "14px",
                            }}
                          >
                            Open document
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled={documentLoading === doc.id}
                            onClick={() => openDocument(doc)}
                            style={{
                              ...buttonStyle,
                              padding: "8px 12px",
                              background: "#2563eb",
                              fontSize: "13px",
                            }}
                          >
                            {documentLoading === doc.id
                              ? "Loading..."
                              : "Get secure document link"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}

                {documentError && (
                  <p role="alert" style={{ color: "#b91c1c" }}>
                    {documentError}
                  </p>
                )}

                <p style={{ fontSize: "12px", color: "#64748b" }}>
                  Secure document links are temporary. Generate a new link if
                  an earlier one expires.
                </p>

                <h4>AI analysis (advisory only)</h4>
                <button
                  type="button"
                  onClick={handleAIAnalysis}
                  disabled={aiAnalysisLoading}
                  style={{
                    ...buttonStyle,
                    background: aiAnalysisLoading ? "#9ca3af" : "#2563eb",
                    marginBottom: "12px",
                  }}
                >
                  {aiAnalysisLoading ? "Analyzing documents..." : "Run AI Analysis"}
                </button>
                {selectedApplication.ai_analysis ? (
                  <div style={{
                    padding: "14px",
                    background: "#fff",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    fontSize: "14px"
                  }}>
                    {(() => {
                      const analysis = selectedApplication.ai_analysis as {
                        summary?: string;
                        business_purpose_assessment?: {
                          declared_activity?: string;
                          cross_border_payment_rationale?: string;
                          document_alignment?: string;
                          explanation?: string;
                        };
                        risk_label?: string;
                        checks?: Record<string, string>;
                        findings?: string[];
                      };
                      const checks = analysis.checks || {};
                      const findings = analysis.findings || [];

                      return (
                        <>
                          <p><strong>Overall Risk:</strong> {analysis.risk_label || "Needs review"}</p>
                          {analysis.summary && (
                            <div style={{ margin: "10px 0", padding: "12px", background: "#eff6ff", borderRadius: "8px" }}>
                              <strong>AI Risk Assessment</strong>
                              <p style={{ marginBottom: 0 }}>{analysis.summary}</p>
                            </div>
                          )}
                          {(analysis.business_purpose_assessment ?? {}) && (
                            <div style={{ margin: "12px 0", padding: "12px", background: "#f0f7ff", border: "1px solid #cbdcf5", borderRadius: "8px" }}>
                              <strong>Business Purpose Assessment</strong>
                              <p><strong>Declared activity:</strong> {analysis.business_purpose_assessment?.declared_activity || "Not assessed"}</p>
                              <p><strong>Cross-border payment rationale:</strong> {analysis.business_purpose_assessment?.cross_border_payment_rationale || "Not assessed"}</p>
                              <p><strong>Document alignment:</strong> {analysis.business_purpose_assessment?.document_alignment || "Unable to check"}</p>
                              <p style={{ marginBottom: 0 }}>{analysis.business_purpose_assessment?.explanation || "No explanation returned by AI. Human reviewer should assess the declaration."}</p>
                            </div>
                          )}
                          <p><strong>Document checks</strong></p>
                          <p>
                            PAN: {checks.pan_format || "N/A"} |
                            GST: {checks.gst_format || "N/A"} |
                            Name: {checks.name_consistency || "N/A"} |
                            GST-PAN: {checks.gst_pan_consistency || "N/A"}
                          </p>
                          <p><strong>All AI Findings:</strong></p>
                          {findings.length ? (
                            <ul>
                              {findings.map((item, index) => (
                                <li key={index}>{item}</li>
                              ))}
                            </ul>
                          ) : (
                            <p>No findings returned by AI.</p>
                          )}
                          <p><strong>Human reviewer decision required.</strong></p>
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  <p>No AI analysis is available for this application yet.</p>
                )}

                {selectedApplication.ai_analyzed_at && (
                  <p style={{ fontSize: "12px", color: "#64748b" }}>
                    AI analysis time:{" "}
                    {new Date(
                      selectedApplication.ai_analyzed_at
                    ).toLocaleString()}
                  </p>
                )}

                <section style={{ margin: '20px 0', padding: '16px', border: '1px solid #cbd5e1', borderRadius: '10px', background: '#f8fafc' }}>
                  <h4 style={{ marginTop: 0 }}>Case Copilot</h4>
                  <p style={{ fontSize: '13px', color: '#64748b' }}>Ask questions about this selected merchant case. AI answers are advisory only.</p>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={copilotQuestion}
                    onChange={(e) => setCopilotQuestion(e.target.value)}
                    placeholder='Ask about the merchant name, PAN/GST match, or bank details...'
                    style={{ ...inputStyle, resize: 'vertical' }}
                  />
                  <button type='button' onClick={askCaseCopilot} disabled={copilotLoading || copilotQuestion.trim().length < 2} style={{ ...buttonStyle, background: copilotLoading ? '#9ca3af' : '#172033' }}>
                    {copilotLoading ? 'Checking this case...' : 'Ask Case Copilot'}
                  </button>
                  {copilotAnswer && (
                    <div style={{ marginTop: '14px', padding: '12px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                      <p style={{ whiteSpace: 'pre-wrap' }}>{copilotAnswer.answer}</p>
                      <p style={{ fontSize: '12px', color: '#64748b' }}>Sources: {copilotAnswer.sources.length ? copilotAnswer.sources.join(', ') : 'None'} | Confidence: {copilotAnswer.confidence}</p>
                    </div>
                  )}
                </section>
                <h4>Record human decision</h4>
                <div style={{ marginBottom: "14px" }}>
  <p style={{ fontWeight: 600 }}>Documents to request (select all that apply)</p>
  {[
    { value: "pan", label: "PAN Card (legacy)" },
    { value: "gst", label: "GST Certificate" },
    { value: "bank_proof", label: "Bank Proof" },
    { value: "udyam", label: "Udyam Registration" },
    { value: "shop_licence", label: "Shop & Establishment Licence" },
    { value: "iec", label: "IEC Certificate" },
    { value: "other", label: "Other Supporting Documents" },
    { value: "business_pan", label: "Business PAN" },
    { value: "partnership_deed", label: "Partnership Deed" },
    { value: "pan_card", label: "PAN Card (legacy alternate)" },
    { value: "bank_statement", label: "Bank Statement (legacy)" },
    { value: "purpose_declaration", label: "Purpose Declaration (legacy)" },
  ].map((option) => (
    <label key={option.value} style={{ display: "flex", alignItems: "center", gap: "8px", margin: "8px 0", fontWeight: 400 }}>
      <input type="checkbox" checked={requestedDocuments.includes(option.value)} onChange={(event) => setRequestedDocuments((current) => event.target.checked ? [...current, option.value] : current.filter((value) => value !== option.value))} />
      {option.label}
    </label>
  ))}
</div>
                <label htmlFor="decisionReason">Reason (required)</label>
                <textarea
                  id="decisionReason"
                  rows={4}
                  minLength={3}
                  maxLength={1000}
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                  placeholder="Explain the reason for your decision."
                  style={{ ...inputStyle, resize: "vertical" }}
                />

                <div
                  style={{
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    disabled={
                      decisionLoading || decisionReason.trim().length < 3
                    }
                    onClick={() => handleDecision("approved")}
                    style={{ ...buttonStyle, background: "#15803d" }}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={
                      decisionLoading || decisionReason.trim().length < 3
                    }
                    onClick={() => handleDecision("changes_requested")}
                    style={{ ...buttonStyle, background: "#b45309" }}
                  >
                    Request Info
                  </button>
                  <button
                    type="button"
                    disabled={
                      decisionLoading || decisionReason.trim().length < 3
                    }
                    onClick={() => handleDecision("rejected")}
                    style={{ ...buttonStyle, background: "#b91c1c" }}
                  >
                    Reject
                  </button>
                </div>
                {decisionLoading && <p>Saving reviewer decision...</p>}
              </div>
            )}
          </>
        )}

        {reviewerError && (
          <p
            role="alert"
            style={{ color: "#b91c1c", marginTop: "16px" }}
          >
            {reviewerError}
          </p>
        )}
        {reviewerMessage && (
          <p
            role="status"
            style={{ color: "#15803d", marginTop: "16px" }}
          >
            {reviewerMessage}
          </p>
        )}
      </section>

        </>
      )}
      <div
        role="region"
        aria-label="PayPal Sandbox payment information"
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          width: "100%",
          overflow: "hidden",
          background: "#071D49",
          color: "#FFFFFF",
          padding: "14px 0",
          zIndex: 1000,
          boxShadow: "0 -4px 18px rgba(7,29,73,0.16)",
        }}
      >
        <div
          className="merchant-relay-ticker-track"
          style={{
            display: "flex",
            width: "max-content",
            animation: "merchantRelayTicker 26s linear infinite",
          }}
        >
          {[1, 2].map((item) => (
            <span
              key={item}
              aria-hidden={item === 2}
              style={{
                whiteSpace: "nowrap",
                paddingRight: "65px",
                fontSize: "14px",
                fontWeight: 600,
                letterSpacing: "0.3px",
              }}
            >
              <strong style={{ color: "#69A8FF", fontSize: "17px" }}>PayPal</strong>
              {"  •  "}
              Payments powered by PayPal Sandbox
              {"  •  "}
              $1.00 USD demo checkout
              {"  •  "}
              MerchantRelay Demo Environment
              {"     "}
            </span>
          ))}
        </div>
      </div>
    </main>
  );
}
