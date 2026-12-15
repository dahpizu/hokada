import { useState } from "react";
import { Camera, Receipt, ShoppingBasket } from "lucide-react";
import { riderSupabase } from "../../lib/supabase";
import { riderApiRequest } from "../../lib/riderApi";
import ErrandItemList from "../Errand/ErrandItemList";

const RECEIPT_BUCKET = "errand-receipts";
const MAX_RECEIPT_EDGE = 1600;

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

// Phone photos are often 5–10 MB; shrink to a legible JPEG before upload.
async function compressReceipt(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_RECEIPT_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not process the photo."))),
      "image/jpeg",
      0.8
    )
  );
}

// Shopping list and budget, shown on both the job offer and the active job.
export function ErrandJobDetails({ delivery }) {
  return (
    <div className="rider-errand-details">
      <div className="rider-errand-badge">
        <ShoppingBasket size={16} />
        GROCERY ERRAND
      </div>
      {Array.isArray(delivery.errand_items) && delivery.errand_items.length ? (
        <ErrandItemList items={delivery.errand_items} />
      ) : (
        <pre className="rider-errand-list">{delivery.shopping_list}</pre>
      )}
      <div className="rider-errand-budget">
        <span>Spend up to</span>
        <strong>{formatNaira(delivery.goods_budget)}</strong>
      </div>
      {delivery.goods_spent != null && (
        <div className="rider-errand-budget">
          <span>Spent at the shop</span>
          <strong>{formatNaira(delivery.goods_spent)}</strong>
        </div>
      )}
      <GroceryMoneyNote delivery={delivery} />
    </div>
  );
}

// Who pays at the shop: HOKADA sends the rider the grocery money first.
function GroceryMoneyNote({ delivery }) {
  if (delivery.goods_spent != null) return null;
  if (!delivery.rider_id) {
    return (
      <p className="rider-float-note">
        💸 HOKADA sends you the grocery money after you accept. You don’t pay with your own money.
      </p>
    );
  }
  if (delivery.float_sent != null) {
    return (
      <p className="rider-float-note sent">
        ✅ HOKADA sent you <strong>{formatNaira(delivery.float_sent)}</strong> for this shopping. Pay at the shop
        with it, then upload the receipt.
      </p>
    );
  }
  return (
    <p className="rider-float-note waiting">
      ⏳ HOKADA is sending <strong>{formatNaira(delivery.goods_budget)}</strong> to your bank account for this
      shopping. Wait for it before paying. Make sure your bank details are saved under My money.
    </p>
  );
}

// Receipt photo + total. Required before the groceries count as bought.
export function ReceiptCapture({ delivery, onSaved }) {
  const [file, setFile] = useState(null);
  const [total, setTotal] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    const spent = Number(total);
    if (!file) return setError("Take a clear photo of the receipt.");
    if (!Number.isFinite(spent) || spent <= 0) return setError("Enter the total on the receipt.");
    if (spent > Number(delivery.goods_budget)) {
      return setError("That is above what the customer paid for groceries. Ask them in chat what to remove.");
    }

    try {
      setSaving(true);
      const photo = await compressReceipt(file);

      const { path, token } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(delivery.id)}/receipt-upload`,
        { method: "POST", body: JSON.stringify({ contentType: "image/jpeg" }) }
      );

      const { error: uploadError } = await riderSupabase.storage
        .from(RECEIPT_BUCKET)
        .uploadToSignedUrl(path, token, photo, { contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const { delivery: updated } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(delivery.id)}/receipt`,
        { method: "POST", body: JSON.stringify({ path, goodsSpent: spent }) }
      );
      onSaved(updated);
    } catch (err) {
      setError(err.message || "Could not upload the receipt.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rider-receipt-capture">
      <strong>
        <Receipt size={18} /> Upload the store receipt
      </strong>
      <label className="rider-receipt-photo">
        <Camera size={18} />
        {file ? file.name : "Take photo of receipt"}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => setFile(event.target.files?.[0] || null)}
          hidden
        />
      </label>
      <label className="rider-receipt-total">
        <span>Receipt total (₦)</span>
        <input
          type="number"
          inputMode="decimal"
          min="1"
          max={delivery.goods_budget}
          value={total}
          onChange={(event) => setTotal(event.target.value)}
          placeholder={`Max ${formatNaira(delivery.goods_budget)}`}
        />
      </label>
      {error && <p className="rider-receipt-error">{error}</p>}
      <button className="rider-pickup-button" onClick={submit} disabled={saving}>
        {saving ? "Uploading…" : "Save receipt"}
      </button>
    </div>
  );
}
