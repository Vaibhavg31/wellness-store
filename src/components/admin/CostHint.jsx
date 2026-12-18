import { Link } from 'react-router-dom';
import { Coins, TriangleAlert } from 'lucide-react';
import { ADMIN_PATH } from '@/contexts/AuthContext';

/** A cost of one bottle keeps its paise (₹103.83), never rounded to whole rupees. */
/** The price the customer pays is a whole-rupee amount (₹449). */
const whole = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const rupees = (n) => `₹${(Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * What the product costs the shop, shown right under the price fields so the price can be set with the real cost in view: the average
 * purchase cost of one bottle (the moving average from Purchases), the cost of the last purchase, and the profit and margin at the price
 * typed above. `cost` is { avgCost, lastCost } from /purchases/admin/costs, or undefined when no purchase has been entered yet.
 * `saved` is false for a product (or pack size) that is not saved yet, because purchases are entered against saved products.
 * A product sold as one bottle talks about "a bottle"; a size or pack (pass its name as `label`) is counted "each", because a purchase of
 * a pack size counts packs.
 */
export default function CostHint({ cost, price, saved = true, label = '' }) {
    const single = !label;
    const per = single ? 'per bottle' : 'each';
    const every = single ? 'on every bottle' : 'on each one you sell';
    const avg = Number(cost?.avgCost) || 0;

    if (!avg) {
        return (
            <p className="flex items-start gap-2 rounded-lg border border-dashed border-admin-border px-3 py-2.5 text-xs text-admin-muted">
                <Coins size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                {saved
                    ? <span>No purchase entered for {single ? 'this bottle' : 'this size'} yet. <Link to={`${ADMIN_PATH}/purchases`} className="font-medium text-primary underline underline-offset-2">Add a purchase</Link> and what {single ? 'a bottle' : 'it'} costs you shows here, to help you set the price.</span>
                    : <span>Save first, then add a purchase in Purchases: what {single ? 'a bottle' : 'it'} costs you will show here, to help you set the price.</span>}
            </p>
        );
    }

    const sell = Number(price) || 0;
    const profit = sell - avg;
    const percent = sell > 0 ? Math.round((profit / sell) * 1000) / 10 : 0;
    const last = Number(cost.lastCost) || 0;
    const loss = sell > 0 && profit < 0;

    return (
        <div className="rounded-xl border border-admin-border bg-white p-3 text-sm" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-2 text-admin-muted"><Coins size={15} aria-hidden="true" />Average purchase cost{label ? ` of ${label}` : ''}</span>
                <span className="font-semibold tabular-nums text-ink">{rupees(avg)} <span className="font-normal text-admin-muted">{per}</span></span>
            </div>
            {last > 0 && Math.round(last * 100) !== Math.round(avg * 100) && (
                <p className="mt-1 text-xs text-admin-muted">The last purchase was at {rupees(last)} {per}.</p>
            )}
            {sell > 0 ? (
                <p className={`mt-2 rounded-lg px-3 py-2 ${loss ? 'bg-danger-tint text-danger' : 'bg-primary-tint text-primary-deep'}`}>
                    {loss
                        ? <span className="inline-flex items-start gap-2"><TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />At {whole(sell)} you lose {rupees(-profit)} {every}. The price is below what it costs you.</span>
                        : <>At {whole(sell)} you earn <strong>{rupees(profit)}</strong> {every}, a margin of <strong>{percent}%</strong>.</>}
                </p>
            ) : (
                <p className="mt-2 text-xs text-admin-muted">Type the price above to see your profit.</p>
            )}
            <p className="mt-2 text-[11px] text-admin-muted">Goods cost only. Delivery, packing and payment charges are not included.</p>
        </div>
    );
}
