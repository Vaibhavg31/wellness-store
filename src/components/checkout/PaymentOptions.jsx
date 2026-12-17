import { Wallet } from 'lucide-react';
import { cn, formatPrice } from '@/utils/formatPrice';

function Option({ value, current, onChange, title, description, icon: Icon }) {
    const selected = current === value;
    return (
        <label className={cn('flex cursor-pointer items-start gap-4 rounded-lg border-2 p-4 transition-colors focus-within:ring-2 focus-within:ring-primary/30', selected ? 'border-primary bg-primary-soft' : 'border-line hover:border-primary/50')}>
            <input type="radio" name="payment" value={value} checked={selected} onChange={() => onChange(value)} className="mt-1 size-4 accent-primary" />
            <span>
                <span className="flex items-center gap-2 font-medium text-ink">{Icon && <Icon size={16} className="text-primary" aria-hidden="true" />} {title}</span>
                <span className="mt-0.5 block text-small text-muted">{description}</span>
            </span>
        </label>
    );
}

export default function PaymentOptions({ value, onChange, razorpayAvailable, codAvailable, onlineEnabledInSettings, razorpayConfigured, codFee = 0, couponNotice = '' }) {
    return (
        <fieldset className="space-y-3">
            <legend className="sr-only">Payment method</legend>
            {razorpayAvailable && <Option value="razorpay" current={value} onChange={onChange} icon={Wallet} title="Pay online" description={codAvailable && codFee > 0 ? 'UPI · Cards · Net banking via Razorpay. No extra charge.' : 'UPI · Cards · Net banking via Razorpay'} />}
            {codAvailable && <Option value="cod" current={value} onChange={onChange} title="Cash on delivery" description={codFee > 0 ? `Pay when your order arrives. Adds ${formatPrice(codFee)} to the total.` : 'Pay when your order arrives'} />}
            {couponNotice && <p className="rounded-lg bg-accent-tint px-4 py-3 text-small text-ink" role="status">{couponNotice}</p>}
            {!razorpayAvailable && !codAvailable && (
                <p className="rounded-lg bg-danger-tint px-4 py-3 text-small text-danger" role="alert">No payment methods are available for the items in your bag. Please contact support.</p>
            )}
            {/* Shoppers are not told about the shop's settings; the developer hint shows only while developing. */}
            {import.meta.env.DEV && !razorpayAvailable && codAvailable && onlineEnabledInSettings && !razorpayConfigured && <p className="px-1 text-caption text-muted">Online payment will appear here once Razorpay keys are configured.</p>}
            {razorpayAvailable && value === 'razorpay' && <p className="px-1 text-caption text-muted">If a payment does not go through, your order is held for 30 minutes so you can try again or pay on delivery instead.</p>}
        </fieldset>
    );
}
