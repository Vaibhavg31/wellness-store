import { Copy, Truck } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { copyText } from '@/utils/copyText';
import { formatOrderDate, isTerminalStatus } from '@/constants/orders';

/** The courier, tracking number and expected date the shop added to this order. Shows nothing until the shop has added one. */
export default function ParcelDetails({ order, className = '' }) {
    const { showToast } = useToast();
    const { carrier, trackingNumber } = order;
    const date = /^\d{4}-\d{2}-\d{2}/.test(order.estimatedDelivery || '') && !isTerminalStatus(order.status) ? order.estimatedDelivery.slice(0, 10) : '';
    if (!carrier && !trackingNumber && !date) return null;

    const copy = async () => {
        const ok = await copyText(trackingNumber);
        showToast(ok ? 'Tracking number copied' : 'Could not copy. Select the number and copy it.', ok ? 'success' : 'error');
    };

    return (
        <section className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`} aria-label="Parcel details">
            <h2 className="mb-2 flex items-center gap-2 font-sans text-body font-semibold text-ink"><Truck size={16} className="text-primary" aria-hidden="true" /> Your parcel</h2>
            <dl className="space-y-1.5 text-small">
                {carrier && <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted">Courier</dt><dd className="font-medium text-ink">{carrier}</dd></div>}
                {trackingNumber && (
                    <div className="flex flex-wrap items-center justify-between gap-x-3">
                        <dt className="text-muted">Tracking number</dt>
                        <dd className="flex items-center gap-1">
                            <span className="break-all font-mono font-medium text-ink">{trackingNumber}</span>
                            <button type="button" onClick={copy} className="grid size-11 place-items-center rounded-full text-muted hover:bg-canvas-alt hover:text-ink" aria-label="Copy tracking number"><Copy size={15} aria-hidden="true" /></button>
                        </dd>
                    </div>
                )}
                {date && <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted">Expected delivery</dt><dd className="font-medium text-ink">{formatOrderDate(`${date}T12:00:00`, { time: false })}</dd></div>}
            </dl>
        </section>
    );
}
