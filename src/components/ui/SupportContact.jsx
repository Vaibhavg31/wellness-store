import { callNumber } from '@/utils/contactInfo';

const link = 'text-primary underline';

/** Inline " or at hello@…, or by phone on +91 … (10 AM to 7 PM)" for policy sentences. Only what the shop has saved is shown. */
export default function SupportContact({ contact }) {
    const call = callNumber(contact);
    const hours = contact?.businessHours?.trim();
    const parts = [
        contact?.email && <>at <a href={`mailto:${contact.email}`} className={link}>{contact.email}</a></>,
        call && <>by phone on <a href={call.href} className={link}>{call.display}</a>{hours ? ` (${hours})` : ''}</>,
    ].filter(Boolean);
    if (parts.length === 0) return null;
    return (
        <> or {parts.map((part, i) => <span key={i}>{i > 0 ? ' or ' : ''}{part}</span>)}</>
    );
}
