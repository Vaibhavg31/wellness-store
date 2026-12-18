import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, MapPin, Plus } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { cn } from '@/utils/formatPrice';

const addressLine = (addr) => `${addr.address}${addr.landmark ? `, ${addr.landmark}` : ''}, ${addr.city}${addr.state ? `, ${addr.state}` : ''} ${addr.pincode}`;

/**
 * The delivery address at checkout when the shopper has addresses saved: only the chosen address is shown, as one card, with "Change" to
 * pick another saved one. Adding a new address happens on its own page (/checkout/address) and brings the shopper back here with it chosen,
 * so the checkout page never fills up with address fields.
 */
export default function SavedAddressList({ addresses, selectedId, onSelect, max, error }) {
    const [changing, setChanging] = useState(false);
    const selected = addresses.find((a) => a.id === selectedId);
    const choosing = changing || !selected;
    const canAdd = addresses.length < max;

    return (
        <div>
            {!choosing && selected && (
                <div className="flex items-start gap-3 rounded-lg border-2 border-primary bg-primary-soft p-4">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-primary text-white"><Check size={16} aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-small font-semibold text-ink">
                            {selected.label || 'Address'}
                            {selected.isDefault && <Badge variant="tint">Default</Badge>}
                        </p>
                        {(selected.name || selected.phone) && <p className="mt-0.5 text-small text-ink">{[selected.name, selected.phone].filter(Boolean).join(' · ')}</p>}
                        <p className="mt-0.5 break-words text-small text-muted">{addressLine(selected)}</p>
                    </div>
                    {addresses.length > 1 && (
                        <button type="button" onClick={() => setChanging(true)} className="-my-1 shrink-0 rounded-full px-3 py-2 text-small font-semibold text-primary hover:bg-primary-tint">Change</button>
                    )}
                </div>
            )}

            {choosing && (
                <fieldset>
                    <legend className="mb-3 flex w-full items-center justify-between gap-2 text-small font-semibold text-ink">
                        <span>Choose where to deliver</span>
                        <span className="text-caption font-normal tabular-nums text-muted">{addresses.length}/{max} saved</span>
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                        {addresses.map((addr) => {
                            const isSelected = selectedId === addr.id;
                            return (
                                <label key={addr.id} className={cn('relative flex cursor-pointer items-start gap-3 rounded-lg border-2 p-4 transition-colors focus-within:ring-2 focus-within:ring-primary/30', isSelected ? 'border-primary bg-primary-soft' : 'border-line hover:border-primary/50')}>
                                    <input type="radio" name="checkout-saved-address" value={addr.id} checked={isSelected} onChange={() => { onSelect(addr); setChanging(false); }} className="mt-1 size-4 accent-primary" />
                                    <span className="min-w-0 flex-1">
                                        <span className="flex flex-wrap items-center gap-2">
                                            <span className="text-small font-medium text-ink">{addr.label || 'Address'}</span>
                                            {addr.isDefault && <Badge variant="tint">Default</Badge>}
                                        </span>
                                        <span className="mt-1.5 block break-words text-small text-muted">{addressLine(addr)}</span>
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </fieldset>
            )}

            {error && <p className="mt-3 rounded-lg bg-danger-tint px-3 py-2 text-small text-danger" role="alert">{error}</p>}

            <div className="mt-4 flex flex-wrap items-center gap-3">
                {canAdd
                    ? <Link to="/checkout/address" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary px-4 text-small font-semibold text-primary transition-colors hover:bg-primary-tint"><Plus size={16} aria-hidden="true" /> Add a new address</Link>
                    : <p className="flex items-center gap-2 text-caption text-muted"><MapPin size={14} aria-hidden="true" /> You have {max} saved addresses, the most you can keep. Delete one in your account to add another.</p>}
                {changing && selected && <button type="button" onClick={() => setChanging(false)} className="min-h-11 text-small font-medium text-muted hover:text-primary">Keep {selected.label || 'this address'}</button>}
            </div>
        </div>
    );
}
