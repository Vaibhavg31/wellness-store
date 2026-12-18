/**
 * The grey hint text inside empty fields, kept in one place so every form says it the same way.
 * Rules: short enough to fit a 360 px phone, an example where an example helps ("e.g. Mumbai"), never a repeat of the label,
 * and the real format for numbers and codes. The colour lives in the --color-placeholder token (styles/tokens.css).
 */
export const PH = {
    name: 'e.g. Priya Sharma',
    email: 'you@example.com',
    phone: '98765 43210',
    password: 'Your password',
    newPassword: 'At least 8 characters',
    currentPassword: 'Your current password',
    confirmPassword: 'Type it once more',
    pincode: 'e.g. 400001',
    street: 'House or flat no., building, street',
    landmark: 'e.g. Near City Mall',
    city: 'e.g. Mumbai',
    state: 'e.g. Maharashtra',
    addressLabel: 'e.g. Home or Work',
    orderId: 'From your confirmation',
    orderContact: 'Used when you ordered',
    code: 'Enter code',
    otp: '000000',
    message: 'How can we help you?',
    review: 'What did you like, and how did it work for you?',
    reasonNote: 'A few words are enough',
};
