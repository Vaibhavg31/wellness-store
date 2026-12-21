import {
    BENEFITS,
    BRAND_DESCRIPTION,
    BRAND_NAME,
    BRAND_SHORT,
    BRAND_TAGLINE,
    CONTACT_EMAIL,
    DELIVERY_FEE,
    FAQS,
    FREE_DELIVERY_THRESHOLD,
    INSTAGRAM_HANDLE,
    INSTAGRAM_IMAGES,
    INSTAGRAM_TAGLINE,
    INSTAGRAM_URL,
    NAV_LINKS,
    WHATSAPP_DEFAULT_MESSAGE,
} from '@/constants';

/** Hero stage, bundled Chikit packshot lineup. */
const HERO_PRODUCT_IMAGES = ['/catalog/home/hero.webp'];

/** Canonical defaults, merged with API settings; constants remain ultimate fallback. */
export const DEFAULT_SITE_CONTENT = {
    siteName: BRAND_NAME,
    brandName: BRAND_NAME,
    brandShort: BRAND_SHORT,
    brandTagline: BRAND_TAGLINE,
    brandDescription: BRAND_DESCRIPTION,
    logo: '',
    favicon: '',

    theme: {
        primaryColor: '#602460',
        primaryLight: '#7A3380',
        primaryDark: '#431A43',
        accentColor: '#FEE1C5',
        accentLight: '#FFF3E6',
        tintColor: '#F1E4F2',
        backgroundColor: '#FFFFFF',
        textColor: '#241720',
        fontHeading: '"Lora", Georgia, serif',
        fontBody: '"Poppins", system-ui, sans-serif',
    },

    contact: {
        email: CONTACT_EMAIL,
        // The shop's real number, so a first visit shows the same Contact page and WhatsApp button as the saved settings (nothing pops in later and shifts the page).
        whatsappNumber: '919724020699',
        whatsappDisplay: '+91 97240 20699',
        whatsappDefaultMessage: WHATSAPP_DEFAULT_MESSAGE,
        businessHours: '10 AM to 7 PM',
        address: '',
        phone: '+91 97240 20699',
    },

    social: {
        instagramHandle: INSTAGRAM_HANDLE,
        instagramUrl: INSTAGRAM_URL,
        instagramTagline: INSTAGRAM_TAGLINE,
    },

    delivery: {
        fee: DELIVERY_FEE,
        freeThreshold: FREE_DELIVERY_THRESHOLD,
        returnDays: 7,
    },

    payments: {
        codEnabled: true,
        onlinePaymentEnabled: true,
    },

    services: {
        emailEnabled: true,
        otpEnabled: true,
        googleSignInEnabled: true,
    },

    navLinks: NAV_LINKS,

    // Landing page (client brief v1): banner, running feature ribbon, trending, the whole range by category, Watch & Shop, trust, reviews. The earlier hero, shop-by-need, day ritual and bundles are off but still available.
    sections: {
        bannerSlider: true,
        brandMarquee: true,
        trending: true,
        bestSellers: true,
        offersSlider: true,
        categoryShelves: true,
        wellRange: false,
        bottomRibbon: true,
        watchShop: true,
        whyChoose: true,
        reviews: true,
        newsletter: true,
        promoBanner: true,
        hero: false,
        categories: false,
        dayRitual: false,
        bundles: false,
        routineBuilder: false,
        packExplorer: false,
        herbAtlas: false,
        doshaQuiz: false,
        banners: false,
        videoBanner: false,
        instagram: false,
    },

    promo: {
        enabled: true,
        text: 'Use code',
        code: 'WELCOME10',
        suffix: 'for 10% off your first order',
        href: '/shop',
    },

    // Site-wide on-load announcement popup, off by default, admin-managed
    // from Content Manager. `type` steers which fields matter: "coupon"
    // shows couponCode, "product" shows productId, "festival"/"info" are
    // just title+message+image+CTA.
    popup: {
        enabled: false,
        type: 'info',
        title: `Welcome to ${BRAND_NAME}`,
        message: 'Sign up for our newsletter and get 10% off your first order.',
        image: '',
        ctaLabel: 'Shop Now',
        ctaHref: '/shop',
        couponCode: 'WELCOME10',
        productId: null,
        delaySeconds: 2,
        frequency: 'session', // 'session' | 'every_visit' | 'once'
    },

    // Renders nothing on the storefront until a video is uploaded, safe to
    // leave the section toggle on by default.
    videoBanner: {
        videoUrl: '',
        poster: '',
        title: '',
        subtitle: '',
        ctaLabel: '',
        ctaHref: '',
        fit: 'cover',
        width: null,
        height: null,
    },

    hero: {
        badge: 'FSSAI & Lab Tested',
        headline: 'Ancient Wisdom for',
        headlineAccent: 'Modern Living',
        subheadline: BRAND_DESCRIPTION,
        primaryCta: { label: 'Shop Now', href: '/shop' },
        featuredProductId: '',
        images: HERO_PRODUCT_IMAGES,
        productImageIds: [],
        trustBadges: [
            { icon: 'shield', label: 'Ayurveda Certified' },
            { icon: 'truck', label: 'Cash on Delivery' },
            { icon: 'sparkles', label: '100% Natural' },
        ],
    },

    marquee: {
        items: [
            'FSSAI & GMP Certified',
            'Authentic Ayurvedic Formulations',
            'Lab Tested Purity',
            'Free Delivery Above ₹1999',
            '7-Day Easy Returns',
        ],
    },

    featured: {
        collectionTitle: 'Shop the range',
        stylesTitle: 'The Chikit range',
        viewAllLabel: 'View all',
        productCount: 8,
    },

    whyChoose: {
        subtitle: 'Why Choose Us',
        title: 'Ayurveda You Can Trust',
        description: 'From sourcing to lab testing, every step is built around Ayurvedic tradition and transparency.',
        benefits: BENEFITS,
        ctaText: "Stay connected with us on Instagram and WhatsApp. We're always happy to help.",
    },

    certifiedBanner: {
        badge: 'FSSAI & GMP Certified',
        title: 'Purity You Can Verify',
        description: 'Every product is manufactured in certified facilities and third-party lab tested before it reaches you.',
        ctaLabel: 'See Our Certifications',
        ctaHref: '/about',
        image: '/catalog/home/certified.webp',
    },

    newsletter: {
        badge: 'Chikit Updates',
        title: 'Stay in the loop',
        description: 'Be the first to hear about new products, offers, and Ayurvedic wellness tips.',
        buttonLabel: 'Subscribe',
        disclaimer: 'No spam. Unsubscribe anytime.',
        successMessage: 'Thank you for subscribing!',
    },

    instagram: {
        subtitle: `@${INSTAGRAM_HANDLE}`,
        title: 'Follow us',
        description: INSTAGRAM_TAGLINE,
        stripLabel: 'Follow us on Instagram',
        images: INSTAGRAM_IMAGES,
    },

    about: {
        heroTitle: 'Our Story',
        heroDescription: `${BRAND_NAME} was founded on a simple belief: ancient Ayurvedic wisdom shouldn't mean compromising on purity or modern-day convenience.`,
        storyBadge: 'The Beginning',
        storyTitle: 'Ayurveda, Honestly Made',
        storyParagraphs: [
            `${BRAND_NAME} was founded with a simple yet powerful vision: to make authentic, lab-tested Ayurvedic wellness accessible to every household.`,
            'Every product we make is carefully sourced and tested, combining traditional Ayurvedic knowledge with modern quality standards.',
        ],
        storyImage: '/catalog/home/about-story.webp',
        missionTitle: 'Our Mission',
        missionText: 'To make authentic, lab-tested Ayurvedic wellness accessible to every household.',
        visionTitle: 'Our Vision',
        visionText: "To become India's most trusted Ayurveda and wellness brand, known for transparency and quality.",
        valuesSubtitle: 'What Drives Us',
        valuesTitle: 'Mission & Vision',
    },

    contactPage: {
        subtitle: 'Get in Touch',
        title: 'Contact Us',
        description: "We'd love to hear from you. Our team is here to help.",
        faqs: FAQS,
    },

    footer: {
        tagline: BRAND_TAGLINE,
        description: BRAND_DESCRIPTION,
        newsletterTitle: 'Stay in the loop',
        newsletterDescription: 'Be the first to hear about new products, offers, and Ayurvedic wellness tips.',
        instagramCardText: 'Wellness tips, product stories & behind-the-scenes.',
    },

    // Newer admin-editable storefront options (stored as one JSON value on the server).
    extras: {
        delivery: { minDays: 0, maxDays: 0, codFee: 0 }, // 0 = no delivery-date promise shown
        disclaimer: 'These statements have not been evaluated by the FSSAI. This product is not intended to diagnose, treat, cure or prevent any disease and is not a substitute for medical advice. Results may vary from person to person.',
        announcements: [],
        restockReminderDays: 30,
        reviewRequestDays: 1,
        expertChat: true,
        concerns: [], // [{ label, slug, search, image, icon, enabled }] → the Concern menu and /concern pages (empty = the built-in list)
        ribbonMenu: [], // [{ key, label, enabled }] for the top ribbon (empty = New Launches, Concerns, Offers, Chikit Club Card, Quick Help)
        bottomRibbon: { words: [] },
        ribbon: { items: [] }, // [{ icon, title, sub }] running promise ribbon (empty = built from the delivery settings)
        trending: { title: 'Trending now', auto: true, keywords: [] }, // search chips under the banner: [{ label, query }]
        bestSellers: { title: 'Most loved right now', subtitle: 'What shoppers are adding to their bag this week.', mode: 'auto', productIds: [], count: 4 }, // product shelf above the offers
        watchShop: { title: 'Watch & Shop', subtitle: 'See it in action, then add it to your bag.', reels: [] }, // [{ id, title, videoUrl, poster, productId }]
        club: {
            enabled: true,
            cardName: 'Chikit Club Card',
            discountPercent: 10,
            tagline: 'Members pay less on most of the range, every day.',
            benefits: ['Member prices on most products', 'Early access to new launches', 'Birthday surprise from Chikit'],
            showPrices: true, // show real products with their usual and Chikit Club price (home band and the Club page)
            priceCount: 8, // how many of them
            birthdayMessage: 'Wishing you a year of good health and good days. Thank you for being part of the Chikit Club.',
            birthdayCode: '', // optional gift code for the birthday greeting (a hidden coupon)
        },
        // Text for sections that fall back to the built-in suggestions in src/data/*.js while these are empty
        routines: { title: '', description: '', goals: [] },
        dayRitual: { title: '', description: '', stages: [] },
        herbs: { title: '', description: '', items: [] },
        packs: {}, // { [productId]: { kind, body, cap, accent, name, sub, note } } look of each pack in Explore in 3D
        popup: { categorySlug: '', startsAt: '', endsAt: '', pages: 'all' }, // extra popup options; see AnnouncementPopup
        spin: { cooldownDays: 30, segments: [] }, // spin-the-wheel slices: [{ label, couponId, weight }]
        shelves: { mode: 'auto', limit: 8, items: [] }, // homepage category shelves: custom items = [{ categorySlug, subtitle }]
        topSlider: { mode: 'images', autoplaySeconds: 6, video: { url: '', poster: '', width: 0, height: 0, title: '', subtitle: '', ctaLabel: '', ctaHref: '' } }, // top section: image slider or one video
        nav: { mode: 'ribbon', showAll: true, shopLabel: 'Shop' }, // top bar: 'ribbon' (New Launches · Concern · Offers · Club Card · Help), 'categories' or 'links' (custom list)
        offerTab: {
            enabled: false,
            tabLabel: 'Get 10% OFF',
            side: 'right',
            couponId: '',
            title: 'Get 10% off your first order',
            subtitle: 'Join Chikit updates and we will send your code right away.',
            steps: ['Enter your email', 'Get your coupon code instantly', 'Use it at checkout'],
            requireEmail: true,
            buttonLabel: 'Get my code',
            delaySeconds: 3,
            pages: 'all',
        },
    },

    seo: {
        title: 'Chikit | Ayurveda and Wellness',
        description: BRAND_DESCRIPTION,
    },
};
