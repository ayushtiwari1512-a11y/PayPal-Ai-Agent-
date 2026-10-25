
import { useState } from "react";

type SubmissionResult = {
  message?: string;
  error?: string;
  application?: {
    id: string;
    status: string;
    created_at: string;
  };
};

export default function App() {
  const [businessName, setBusinessName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [email, setEmail] = useState("");
  const [paypalEmail, setPaypalEmail] = useState("");
  const [purpose, setPurpose] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SubmissionResult | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setResult(null);

    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          business_name: businessName,
          legal_name: legalName,
          contact_email: email,
          paypal_merchant_email: paypalEmail,
          purpose_declaration: purpose,
          purpose_confirmed: confirmed,
        }),
      });

      const data: SubmissionResult = await response.json();

      if (!response.ok) {
        setResult({ error: data.error || "Submission failed." });
        return;
      }

      setResult(data);
      setBusinessName("");
      setLegalName("");
      setEmail("");
      setPaypalEmail("");
      setPurpose("");
      setConfirmed(false);
    } catch {
      setResult({
        error: "Could not connect to the server. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "12px",
    marginTop: "6px",
    marginBottom: "16px",
    border: "1px solid #d1d5db",
    borderRadius: "8px",
    boxSizing: "border-box",
    fontSize: "15px",
  };

  return (
    <main
      style={{
        maxWidth: "680px",
        margin: "40px auto",
        padding: "24px",
        fontFamily: "Arial, sans-serif",
        color: "#172033",
      }}
    >
      <p style={{ color: "#2563eb", fontWeight: 700 }}>
        MERCHANTRELAY
      </p>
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
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />

        <label htmlFor="paypalEmail">PayPal merchant email (optional)</label>
        <input
          id="paypalEmail"
          type="email"
          value={paypalEmail}
          onChange={(e) => setPaypalEmail(e.target.value)}
          style={inputStyle}
        />

        <label htmlFor="purpose">RBI Purpose Declaration *</label>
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
          I confirm that the business and payment-purpose information
          provided is accurate to the best of my knowledge.
        </label>

        <button
          type="submit"
          disabled={loading}
          style={{
            width: "100%",
            padding: "14px",
            border: 0,
            borderRadius: "8px",
            background: loading ? "#9ca3af" : "#2563eb",
            color: "white",
            fontWeight: 700,
            fontSize: "16px",
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Submitting..." : "Submit for Review"}
        </button>
      </form>

      {result?.error && (
        <p role="alert" style={{ color: "#b91c1c", marginTop: "20px" }}>
          {result.error}
        </p>
      )}

      {result?.application && (
        <section
          aria-live="polite"
          style={{
            marginTop: "24px",
            padding: "18px",
            border: "1px solid #bbf7d0",
            borderRadius: "8px",
            background: "#f0fdf4",
          }}
        >
          <h2 style={{ marginTop: 0 }}>Application submitted</h2>
          <p>{result.message}</p>
          <p>
            <strong>Status:</strong> {result.application.status}
          </p>
          <p>
            <strong>Application ID:</strong>
          </p>
          <code style={{ overflowWrap: "anywhere" }}>
            {result.application.id}
          </code>
        </section>
      )}

      <p style={{ color: "#6b7280", fontSize: "12px", marginTop: "24px" }}>
        Demo MVP: reviewer authentication, automated risk assessment and
        PayPal checkout are not yet implemented.
      </p>
    </main>
  );
}
