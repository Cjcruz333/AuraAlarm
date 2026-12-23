import React, { useState, useEffect } from 'react';
import { 
  X, 
  Crown, 
  Check, 
  Sparkles, 
  ShieldCheck, 
  CreditCard, 
  Building2, 
  Lock, 
  CheckCircle2, 
  ArrowRight, 
  Copy, 
  Globe, 
  Upload, 
  FileText, 
  Clock, 
  AlertCircle, 
  Eye, 
  ShieldAlert,
  DollarSign,
  Landmark,
  Wallet
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { BottomSheet } from './BottomSheet.jsx';
import { useAppMode } from '../utils/appMode.js';
import { resizeImageToJpeg } from '../utils/imageResize.js';

export const VIP_HOME_STARTING_LABEL = 'From ₦5,800';
export const VIP_HOME_STARTING_LABEL_INTL = 'From ₦8,700 (about $5.99)';
const SHOW_LEGACY_PAYMENT_TABS = false;
const SHOW_CARD_CHECKOUT = true;

// Supported worldwide currencies and rates
const CURRENCIES = {
  USD: { symbol: '$', name: 'US Dollar', rate: 1.0, flag: '🇺🇸', code: 'USD' },
  EUR: { symbol: '€', name: 'Euro', rate: 0.92, flag: '🇪🇺', code: 'EUR' },
  GBP: { symbol: '£', name: 'British Pound', rate: 0.79, flag: '🇬🇧', code: 'GBP' },
  NGN: { symbol: '₦', name: 'Nigerian Naira', rate: 1450, flag: '🇳🇬', code: 'NGN' },
  CAD: { symbol: 'CA$', name: 'Canadian Dollar', rate: 1.37, flag: '🇨🇦', code: 'CAD' },
  AUD: { symbol: 'AU$', name: 'Australian Dollar', rate: 1.52, flag: '🇦🇺', code: 'AUD' },
  INR: { symbol: '₹', name: 'Indian Rupee', rate: 84.5, flag: '🇮🇳', code: 'INR' },
  ZAR: { symbol: 'R', name: 'South African Rand', rate: 18.2, flag: '🇿🇦', code: 'ZAR' },
  KES: { symbol: 'KSh', name: 'Kenyan Shilling', rate: 130, flag: '🇰🇪', code: 'KES' },
  GHS: { symbol: 'GH₵', name: 'Ghanaian Cedi', rate: 15.5, flag: '🇬🇭', code: 'GHS' },
  AED: { symbol: 'AED', name: 'UAE Dirham', rate: 3.67, flag: '🇦🇪', code: 'AED' },
  JPY: { symbol: '¥', name: 'Japanese Yen', rate: 154, flag: '🇯🇵', code: 'JPY' }
};

const POPULAR_BANKS = [
  'Access Bank',
  'GTBank (Guaranty Trust Bank)',
  'Zenith Bank',
  'First Bank of Nigeria',
  'UBA (United Bank for Africa)',
  'OPay',
  'Palmpay',
  'Kuda Bank',
  'Moniepoint Microfinance Bank',
  'Fidelity Bank',
  'Stanbic IBTC Bank',
  'Sterling Bank',
  'Wema Bank / ALAT',
  'Union Bank',
  'FCMB',
  'Ecobank',
  'Polaris Bank',
  'Keystone Bank',
  'Other Bank'
];

const DEFAULT_BANK_DETAILS = {
  bankName: 'Fidelity Bank PLC',
  accountName: 'CHIEMERIA JOHN OKEKE',
  accountNumber: '6674010964',
  supportEmail: 'okeke12347@gmail.com'
};

export const UpgradeProModal = ({ isOpen, onClose, onOpenAdmin, onRequestAuth }) => {
  const { user, setUser, refreshUser } = useAuth();
  const isAppMode = useAppMode();
  
  const [currency, setCurrency] = useState('NGN');
  const [detectedLocation, setDetectedLocation] = useState('');
  const [isNigeria, setIsNigeria] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState('pro_duo');
  const [paymentTab, setPaymentTab] = useState('bank'); // Default to bank transfer for Nigeria
  
  // Bank details state (server value wins over DEFAULT_BANK_DETAILS)
  const [bankDetails, setBankDetails] = useState(DEFAULT_BANK_DETAILS);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [copiedUssd, setCopiedUssd] = useState(false);
  const [copyError, setCopyError] = useState('');

  // Proof of Payment Form State (REQUIRED for Fidelity Bank)
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('Access Bank');
  const [transactionRef, setTransactionRef] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState(null);
  const [transferNotes, setTransferNotes] = useState('');
  
  // Card form state
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardName, setCardName] = useState(user?.name || '');
  const [cardBrand, setCardBrand] = useState('Card');

  // Pending proof verification state
  const [pendingProof, setPendingProof] = useState(null);

  // 7-day free trial state
  const [trialDaysLeft, setTrialDaysLeft] = useState(null);
  const [trialEndsAt, setTrialEndsAt] = useState(null);
  const [isTrialActive, setIsTrialActive] = useState(false);

  // Loading & error
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [agreedToPaymentRules, setAgreedToPaymentRules] = useState(false);

  const copyText = async (value, setCopied) => {
    setCopied(false);
    setCopyError('');
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is not available');
      }
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (err) {
      console.error('Clipboard copy failed:', err);
      setCopyError('Could not copy. Please select and copy the text manually.');
    }
  };

  // Lock currency to NGN while only Fidelity Bank + Paystack NGN checkout are shown
  useEffect(() => {
    if (!SHOW_LEGACY_PAYMENT_TABS) {
      setCurrency('NGN');
      return;
    }
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      setDetectedLocation(tz);

      if (tz.includes('Lagos') || tz.includes('Nigeria')) {
        setCurrency('NGN');
      } else if (tz.includes('London') || tz.includes('Belfast')) {
        setCurrency('GBP');
      } else if (tz.includes('Europe')) {
        setCurrency('EUR');
      } else if (tz.includes('Toronto') || tz.includes('Vancouver')) {
        setCurrency('CAD');
      } else if (tz.includes('Sydney') || tz.includes('Australia')) {
        setCurrency('AUD');
      } else if (tz.includes('Kolkata') || tz.includes('India')) {
        setCurrency('INR');
      } else if (tz.includes('Johannesburg') || tz.includes('South_Africa')) {
        setCurrency('ZAR');
      } else if (tz.includes('Nairobi') || tz.includes('Kenya')) {
        setCurrency('KES');
      } else if (tz.includes('Accra') || tz.includes('Ghana')) {
        setCurrency('GHS');
      } else if (tz.includes('Dubai') || tz.includes('United_Arab_Emirates')) {
        setCurrency('AED');
      } else if (tz.includes('Tokyo') || tz.includes('Japan')) {
        setCurrency('JPY');
      } else {
        setCurrency('USD');
      }
    } catch {
      setCurrency('NGN');
    }
  }, [isOpen]);

  // Fetch server bankDetails and server-decided pricing region when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    api.getSubscriptionPlans().then(res => {
      if (cancelled) return;
      if (res?.bankDetails) {
        setBankDetails(prev => ({
          ...prev,
          ...res.bankDetails
        }));
      }
      if (typeof res?.isNigeria === 'boolean') {
        setIsNigeria(res.isNigeria);
        if (!res.isNigeria) {
          setPaymentTab('card');
        }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isOpen]);

  // Check if current user already has a pending payment proof submitted + trial info
  useEffect(() => {
    if (!isOpen) return;
    if (!user) {
      setPendingProof(null);
      setIsTrialActive(false);
      setTrialDaysLeft(null);
      setTrialEndsAt(null);
      return;
    }
    api.getSubscriptionStatus().then(res => {
      if (res.subscriptionStatus === 'pending_verification' && res.pendingProof) {
        setPendingProof(res.pendingProof);
      } else {
        setPendingProof(null);
      }
      setIsTrialActive(!!res.isFreeTrialActive);
      setTrialDaysLeft(res.trialDaysLeft ?? null);
      setTrialEndsAt(res.trialEndsAt ?? null);
    }).catch(() => {});
  }, [isOpen, user]);

  const handleCardNumberChange = (val) => {
    const raw = val.replace(/\D/g, '').slice(0, 19);
    const formatted = raw.match(/.{1,4}/g)?.join(' ') || raw;
    setCardNumber(formatted);

    if (raw.startsWith('4')) setCardBrand('Visa');
    else if (/^(5[1-5]|2[2-7])/.test(raw)) setCardBrand('Mastercard');
    else if (/^(506|507|650)/.test(raw)) setCardBrand('Verve');
    else if (/^3[47]/.test(raw)) setCardBrand('American Express');
    else setCardBrand('Card');
  };

  const handleExpiryChange = (val) => {
    let raw = val.replace(/\D/g, '').slice(0, 4);
    if (raw.length >= 2) {
      setCardExpiry(`${raw.slice(0, 2)}/${raw.slice(2)}`);
    } else {
      setCardExpiry(raw);
    }
  };

  const handleReceiptFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');

    const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;
    const isPdf = file.type === 'application/pdf' || String(file.name || '').toLowerCase().endsWith('.pdf');

    if (isPdf) {
      if (file.size > MAX_RECEIPT_BYTES) {
        setReceiptFile(null);
        setReceiptPreview(null);
        setErrorMsg('PDF receipt is too large. Please upload a PDF under 3 MB, or take a screenshot of it instead.');
        return;
      }
      setReceiptFile(file);
      setReceiptPreview(null);
      return;
    }

    try {
      const resizedFile = await resizeImageToJpeg(file, {
        maxDim: 1600,
        quality: 0.8,
        maxBytes: MAX_RECEIPT_BYTES,
        filename: 'receipt.jpg'
      });
      setReceiptFile(resizedFile);
      const reader = new FileReader();
      reader.onload = () => setReceiptPreview(reader.result);
      reader.readAsDataURL(resizedFile);
    } catch (err) {
      setReceiptFile(null);
      setReceiptPreview(null);
      setErrorMsg(err.message || 'Please choose a JPG, PNG, WebP screenshot, or PDF under 3 MB.');
    }
  };

  const plans = [
    {
      id: 'pro_monthly',
      name: 'VIP Monthly',
      tagline: 'Individual Circadian & Sleep Master',
      baseUSD: 5.99,
      priceNGN: 5800,
      priceNGNIntl: 8700,
      period: '/ month',
      badge: null,
      highlight: false,
      features: [
        'Unlimited Loved-One Custom Alarm Screens',
        'VIP 528Hz Solfeggio & Astral Sleep Soundscapes',
        'Unlimited Destination Geofence Reminders',
        'Circadian HIIT & Mobility Guided Routines',
        'AES-256-GCM Encrypted Notes Vault'
      ]
    },
    {
      id: 'pro_duo',
      name: 'Aura Duo Couples Pass',
      tagline: 'Connect 2 Accounts with Live Safe Pings',
      baseUSD: 8.99,
      priceNGN: 8700,
      priceNGNIntl: 13000,
      period: '/ month',
      badge: 'MOST POPULAR',
      highlight: true,
      features: [
        'Everything in VIP for 2 Linked Devices',
        'Automated Morning Wake-Up Companion Pings',
        'Live "Arrived Safely" Proximity Beacon',
        'Shared Daily Wake Streak & Inspiration Notes',
        'Direct Priority Support with Developer'
      ]
    },
    {
      id: 'pro_lifetime',
      name: 'Founder Lifetime VIP',
      tagline: 'Pay Once, Enjoy Unlimited Access Forever',
      baseUSD: 73.99,
      priceNGN: 71100,
      priceNGNIntl: 107300,
      period: 'one-time',
      badge: 'BEST VALUE',
      highlight: false,
      features: [
        'Zero Recurring Fees — Lifetime Access to All Features',
        'All Future Sleep Sounds, AI Voice Drops & Updates Included',
        'Exclusive Golden Founder Badge on Dashboard',
        'Direct 1-on-1 Support (okeke12347@gmail.com)',
        '7-Day 100% Money-Back Guarantee'
      ]
    }
  ];

  if (!isOpen) return null;

  const currentPlan = plans.find(p => p.id === selectedPlanId) || plans[1];
  const currInfo = CURRENCIES[currency] || CURRENCIES.USD;
  const getPlanNgn = (plan) => (isNigeria ? plan.priceNGN : plan.priceNGNIntl);

  const calculatePrice = (baseUSD, planObj = currentPlan) => {
    if (currency === 'NGN') return getPlanNgn(planObj).toLocaleString();
    const raw = baseUSD * currInfo.rate;
    if (currency === 'INR' || currency === 'JPY' || currency === 'KES') return Math.round(raw).toLocaleString();
    return (Math.round(raw * 100) / 100).toFixed(2);
  };

  const displayPrice = `${currInfo.symbol}${calculatePrice(currentPlan.baseUSD, currentPlan)}`;
  const activePaymentTab = isNigeria ? paymentTab : 'card';

  // --- SUBMIT PROOF OF PAYMENT (STRICT: DOES NOT GRANT ACCESS UNTIL VERIFIED) ---
  const handleSubmitBankProof = async (e) => {
    if (e) e.preventDefault();
    setErrorMsg('');

    // Strict validation: Must provide sender name, bank, and reference
    if (!senderName.trim() || senderName.trim().length < 3) {
      setErrorMsg('Please enter your Sender Account Full Name as shown on your transfer debit alert.');
      return;
    }
    if (!senderBank.trim()) {
      setErrorMsg('Please select or specify the bank you transferred from.');
      return;
    }
    if (!transactionRef.trim() || transactionRef.trim().length < 4) {
      setErrorMsg('Please enter the Bank Transaction Reference / Session ID from your receipt.');
      return;
    }
    if (!agreedToPaymentRules) {
      setErrorMsg('Please confirm that you have read the Terms and Privacy Policy.');
      return;
    }

    setIsProcessing(true);

    try {
      let uploadedReceiptUrl = '';
      if (receiptFile) {
        const uploadRes = await api.uploadReceipt(receiptFile);
        uploadedReceiptUrl = uploadRes.receiptUrl;
      }

      const res = await api.submitBankProof({
        planId: currentPlan.id,
        currency,
        senderName: senderName.trim(),
        senderBank: senderBank.trim(),
        transactionReference: transactionRef.trim(),
        receiptUrl: uploadedReceiptUrl,
        notes: transferNotes.trim()
      });

      // Update user state: isPro REMAINS FALSE!
      if (res.user) {
        setUser(res.user);
      } else {
        await refreshUser();
      }

      // Show Pending Verification screen
      setPendingProof({
        planName: currentPlan.name,
        price: displayPrice,
        period: currentPlan.period,
        senderName: senderName.trim(),
        senderBank: senderBank.trim(),
        transactionReference: transactionRef.trim(),
        receiptUrl: uploadedReceiptUrl,
        date: new Date().toLocaleString()
      });
    } catch (err) {
      console.error('Submit bank proof error:', err);
      setErrorMsg(err.message || 'Failed to submit payment proof. Please check your connection and try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Hosted Paystack Card Checkout Handler (server decides exact NGN amount) ---
  const cardNgnPrice = getPlanNgn(currentPlan);

  const handleProcessCardPayment = async () => {
    setIsProcessing(true);
    setErrorMsg('');

    try {
      const res = await api.initializePaystackCheckout(currentPlan.id, cardNgnPrice);
      if (!res?.authorizationUrl) {
        throw new Error('Could not open Paystack checkout. Please try again or use bank transfer.');
      }
      if (isAppMode) {
        window.open(res.authorizationUrl, '_system');
        setIsProcessing(false);
      } else {
        window.location.assign(res.authorizationUrl);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Card payment could not be started.');
      setIsProcessing(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      isAppMode={isAppMode}
      maxWidthClass="max-w-2xl"
      hideHeader
      noBodyPadding
      panelClassName="glass-panel border-amber-500/30"
    >
      <div className="relative w-full flex-1 min-h-0 p-4 sm:p-8 overflow-x-hidden overflow-y-auto overscroll-contain">
        
        {/* Golden ambient background */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-amber-500/15 rounded-full blur-[90px] pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-indigo-500/15 rounded-full blur-[90px] pointer-events-none" />

        {/* Modal Close Button */}
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-3 right-3 sm:top-5 sm:right-5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors z-20"
        >
          <X className="w-5 h-5" />
        </button>

        {/* VIEW 1: PENDING VERIFICATION SCREEN (NO PRO ACCESS UNTIL APPROVED) */}
        {pendingProof ? (
          <div className="text-center py-6 space-y-6 relative z-10 animate-fadeIn">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-amber-500/20 border-2 border-amber-500/40 p-0.5 shadow-2xl flex items-center justify-center text-amber-400 animate-pulse">
              <Clock className="w-10 h-10" />
            </div>

            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40 mb-2">
                <Clock className="w-3.5 h-3.5" />
                Status: Pending
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                Payment proof received
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto mt-2">
                Payment proof received. We will confirm within 24 hours.
              </p>
            </div>

            {/* Proof Summary Card */}
            <div className="max-w-md mx-auto p-5 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900/90 to-slate-950 border border-amber-500/30 text-left space-y-3.5 shadow-xl">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <span className="text-sm font-bold text-white">{pendingProof.planName || currentPlan.name}</span>
                <span className="text-[11px] font-bold font-mono text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/30">
                  ⏳ PENDING APPROVAL
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Sender Name</span>
                  <strong className="text-white">{pendingProof.senderName}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Sending Bank</span>
                  <strong className="text-cyan-300">{pendingProof.senderBank}</strong>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Transaction Reference / Session ID</span>
                  <strong className="text-amber-400 font-mono text-xs break-all">{pendingProof.transactionReference}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Settlement Account</span>
                  <span className="text-slate-300">{pendingProof.settlementAccount || `${bankDetails.bankName} (${bankDetails.accountName})`}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Submitted Date</span>
                  <span className="text-slate-300">{pendingProof.date || 'Just now'}</span>
                </div>
              </div>

              {pendingProof.receiptUrl && (
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">Attached Receipt Screenshot:</span>
                  <span className="text-emerald-300 text-xs font-semibold">Receipt attached</span>
                </div>
              )}
            </div>

            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              🔒 VIP Pro access will unlock automatically as soon as Okeke Chiemeria John confirms your transfer in Fidelity Bank.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                onClick={() => { setPendingProof(null); onClose(); }}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-all"
              >
                Close Window
              </button>

              <button
                onClick={() => setPendingProof(null)}
                className="text-xs text-amber-400 hover:underline"
              >
                Submit another transfer proof
              </button>
            </div>
          </div>
        ) : (
          /* VIEW 2: PRICING & PAYMENT SELECTION */
          <div className="space-y-6 relative z-10">
            
            {/* Header */}
            <div className="text-center max-w-lg mx-auto">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold mb-3">
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                <span>OFFICIAL MONETIZATION & VERIFIED VIP PASS</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold leading-[1.2] text-white tracking-normal">
                Upgrade to AuraAlarm VIP
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Unlock 528Hz sleep frequencies, couples companion pings, and worldwide circadian alarms.
              </p>
            </div>

            {/* Rejected Payment Alert Banner */}
            {user?.subscriptionStatus === 'rejected' && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 flex items-start gap-3 text-left">
                <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold text-rose-300">Previous Payment Proof Not Confirmed</p>
                  <p className="text-slate-300">
                    Reason: {user.rejectionReason || 'The transfer could not be confirmed in bank records.'}
                  </p>
                  <p className="text-slate-400">
                    Need help? Contact support at{' '}
                    <a href="mailto:okeke12347@gmail.com" className="text-rose-300 underline hover:text-rose-200">
                      okeke12347@gmail.com
                    </a>.
                  </p>
                  <button
                    type="button"
                    onClick={() => document.getElementById('aura-submit-proof-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-rose-200 hover:text-white underline"
                  >
                    Resubmit payment proof
                  </button>
                </div>
              </div>
            )}

            {/* Guest 7-Day Trial Callout */}
            {!user && (
              <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/35 text-sm">
                <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-indigo-500/20 flex items-center justify-center text-indigo-300">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <p className="font-bold text-white leading-snug">
                    7-Day Free Trial Starts When You Create an Account
                  </p>
                  <p className="text-xs text-indigo-200/80 mt-0.5">
                    No card is needed to start your 7-day free trial. Basic alarms, World Clock, and Stopwatch stay free for guests.
                  </p>
                </div>
              </div>
            )}

            {/* 7-Day Free Trial Banner */}
            {isTrialActive && trialDaysLeft !== null && (
              <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-emerald-500/15 to-teal-500/10 border border-emerald-500/40 text-sm">
                <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-lg">
                  🎁
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-emerald-300 leading-snug">
                    You're on a 7-Day Free Trial!
                  </p>
                  <p className="text-xs text-emerald-200/70 mt-0.5">
                    {trialDaysLeft === 0
                      ? 'Your trial expires today — subscribe now to keep all VIP features.'
                      : `${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} remaining${trialEndsAt ? ` · Expires ${new Date(trialEndsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}`
                    }
                  </p>
                </div>
                <span className="flex-shrink-0 text-[10px] font-extrabold uppercase tracking-wider px-2 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  TRIAL
                </span>
              </div>
            )}

            {/* 7-Day Free Trial Expired Banner */}
            {!isTrialActive && user?.trialEndsAt && Date.parse(user.trialEndsAt) <= Date.now() && !user?.isPro && (
              <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-rose-500/20 via-slate-900 to-amber-500/10 border border-rose-500/50 text-sm shadow-md">
                <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-rose-500/20 flex items-center justify-center text-rose-400 text-lg">
                  <AlertCircle className="w-5 h-5 text-rose-400" />
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <p className="font-bold text-rose-300 leading-snug">
                    Your 7-Day Free Trial Has Ended
                  </p>
                  <p className="text-xs text-rose-200/80 mt-0.5">
                    Your alarms are currently paused. Choose a plan below to reactivate your alarms and all VIP features immediately.
                  </p>
                </div>
                <span className="flex-shrink-0 text-[10px] font-extrabold uppercase tracking-wider px-2 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  EXPIRED
                </span>
              </div>
            )}

            {/* Currency Selector (hidden while only Fidelity Bank + Paystack NGN are active) */}
            {SHOW_LEGACY_PAYMENT_TABS && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 rounded-2xl bg-slate-900/90 border border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Globe className="w-4 h-4 text-indigo-400" />
                  <span>Detected Country / Timezone:</span>
                  <strong className="text-white">{detectedLocation || 'Global'}</strong>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <span className="text-xs text-slate-400 font-medium">Currency:</span>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="bg-slate-950 border border-slate-700 text-amber-300 text-xs font-bold rounded-xl px-3 py-1.5 focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    {Object.entries(CURRENCIES).map(([code, item]) => (
                      <option key={code} value={code} className="bg-slate-950 text-white">
                        {item.flag} {code} ({item.symbol}) - {item.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Plan Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {plans.map((plan) => {
                const isSelected = selectedPlanId === plan.id;
                const priceFormatted = `${currInfo.symbol}${calculatePrice(plan.baseUSD, plan)}`;

                return (
                  <div
                    key={plan.id}
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`relative cursor-pointer rounded-2xl p-4 transition-all duration-200 border flex flex-col justify-between ${
                      isSelected
                        ? 'bg-gradient-to-b from-amber-500/15 via-slate-900 to-slate-950 border-amber-400 shadow-xl shadow-amber-500/10 ring-2 ring-amber-500/30'
                        : 'bg-slate-900/60 hover:bg-slate-900/90 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {plan.badge && (
                      <span className="absolute -top-2.5 right-4 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-md">
                        {plan.badge}
                      </span>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-white">{plan.name}</span>
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          isSelected ? 'border-amber-400 bg-amber-400 text-slate-950' : 'border-slate-600'
                        }`}>
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </div>

                      <div className="my-2">
                        <span className="text-2xl font-extrabold text-white font-mono">{priceFormatted}</span>
                        <span className="text-[11px] text-slate-400 ml-1 font-medium">{plan.period}</span>
                        {!isNigeria && (
                          <p className="text-[10px] text-indigo-300 mt-1">
                            about ${plan.baseUSD.toFixed(2)}, charged in naira; your bank&apos;s rate and fees apply
                          </p>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-400 mb-3">{plan.tagline}</p>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      {plan.features.slice(0, 3).map((feat, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-[11px] text-slate-300">
                          <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Payment Method Selector */}
            <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Select Payment Method
                </span>
                <span className="text-[10px] text-slate-400 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-emerald-400" />
                  Bank Verified Settlement
                </span>
              </div>

              {/* Method Tabs */}
              <div className={`grid gap-2 ${SHOW_LEGACY_PAYMENT_TABS ? 'grid-cols-2 sm:grid-cols-4' : (isNigeria && SHOW_CARD_CHECKOUT) ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {isNigeria && (
                  <button
                    type="button"
                    onClick={() => setPaymentTab('bank')}
                    className={`flex flex-col items-center justify-center p-2.5 rounded-xl text-xs font-bold border transition-all text-center ${
                      activePaymentTab === 'bank'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500 shadow-md ring-1 ring-amber-500/50'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Building2 className="w-4 h-4 text-amber-400 mb-1" />
                    <span>Fidelity Bank & USSD (₦ NGN)</span>
                  </button>
                )}

                {SHOW_CARD_CHECKOUT && (
                  <button
                    type="button"
                    onClick={() => setPaymentTab('card')}
                    className={`flex flex-col items-center justify-center p-2.5 rounded-xl text-xs font-bold border transition-all text-center ${
                      activePaymentTab === 'card'
                        ? 'bg-indigo-600/30 text-white border-indigo-500 shadow-md ring-1 ring-indigo-500/50'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <CreditCard className="w-4 h-4 text-indigo-400 mb-1" />
                    <span>Pay by Card (Paystack)</span>
                  </button>
                )}

                {SHOW_LEGACY_PAYMENT_TABS && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPaymentTab('swift')}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-xl text-xs font-bold border transition-all text-center ${
                        paymentTab === 'swift'
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500 shadow-md ring-1 ring-cyan-500/50'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Landmark className="w-4 h-4 text-cyan-400 mb-1" />
                      <span>Int'l SWIFT Wire ($ USD / € EUR)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentTab('paypal')}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-xl text-xs font-bold border transition-all text-center ${
                        paymentTab === 'paypal'
                          ? 'bg-blue-500/20 text-blue-300 border-blue-500 shadow-md ring-1 ring-blue-500/50'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Wallet className="w-4 h-4 text-blue-400 mb-1" />
                      <span>PayPal ($ USD / Worldwide)</span>
                    </button>
                  </>
                )}
              </div>

              {/* TAB 1: DIRECT FIDELITY BANK TRANSFER & PROOF SUBMISSION (Nigeria only) */}
              {isNigeria && activePaymentTab === 'bank' && (
                <div className="space-y-4 pt-1">

                  {/* 3. SAY WHAT THEY GET: Plan Summary Box */}
                  <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 text-xs space-y-2.5">
                    <div className="flex items-center justify-between border-b border-indigo-500/20 pb-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 block">Selected Plan Summary</span>
                        <h4 className="text-sm font-extrabold text-white">{currentPlan.name}</h4>
                      </div>
                      <div className="text-right">
                        <span className="text-base font-black text-amber-400">{displayPrice}</span>
                        <span className="block text-[10px] text-slate-400">
                          Duration: {currentPlan.period === 'one-time' ? 'Lifetime Access' : '1 Month (30 days)'}
                        </span>
                      </div>
                    </div>

                    <ul className="space-y-1 text-[11px] text-slate-300">
                      {currentPlan.features.slice(0, 4).map((feat, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="pt-2 border-t border-indigo-500/20 space-y-1 text-[11px]">
                      <p className="text-amber-300 font-semibold">
                        ⏱️ Manual payment: your plan is activated within 24 hours after we confirm your transfer.
                      </p>
                      <p className="text-slate-400">
                        💳 One-time payment — there is no automatic billing or recurring charges.
                      </p>
                      <p className="text-indigo-300">
                        🌍 {SHOW_CARD_CHECKOUT
                          ? 'Bank transfer works with Nigerian bank accounts. Outside Nigeria? Use Pay by Card.'
                          : 'Bank transfer works with Nigerian bank accounts. Card payment for international customers is coming soon.'}
                      </p>
                    </div>
                  </div>
                  
                  {/* 1. WHO YOU ARE PAYING & Bank Account Details Card */}
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/40 border border-amber-500/30 text-xs space-y-3.5 shadow-lg">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs text-amber-300 font-extrabold flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-amber-400" />
                        <span>Fidelity Bank Account Details</span>
                      </span>
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-bold border border-emerald-500/30">
                        Zero Processing Fees
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Bank Name</span>
                        <strong className="text-white text-sm">{bankDetails.bankName}</strong>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">Account Name</span>
                        <strong className="text-amber-300 text-sm">{bankDetails.accountName}</strong>
                      </div>
                    </div>

                    {/* Account Number with 1-Click Copy */}
                    <div className="p-3.5 rounded-xl bg-slate-950 border-2 border-amber-500/40 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                          Account Number
                        </span>
                        <span className="text-xl sm:text-2xl font-extrabold text-amber-400 font-mono tracking-[0.16em] sm:tracking-widest whitespace-nowrap">
                          {bankDetails.accountNumber}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => copyText(bankDetails.accountNumber, setCopiedAccount)}
                        className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all active:scale-95 shrink-0"
                      >
                        {copiedAccount ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedAccount ? 'Copied!' : 'Copy Number'}</span>
                      </button>
                    </div>
                    {copyError && (
                      <p role="alert" className="text-[11px] text-rose-300">
                        {copyError}
                      </p>
                    )}

                    {/* Who you are paying trust block */}
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-1 text-[11px] text-slate-300">
                      <p className="font-semibold text-white">Who You Are Paying</p>
                      <p>Built and run by <strong>Okeke Chiemeria John</strong>, Nigeria.</p>
                      <p>
                        Support email:{' '}
                        <a href="mailto:okeke12347@gmail.com" className="text-amber-400 underline hover:text-amber-300">
                          okeke12347@gmail.com
                        </a>
                        {' '}•{' '}
                        <a href="/about.html" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline hover:text-indigo-300">
                          About AuraAlarm
                        </a>
                      </p>
                    </div>

                    {/* USSD Quick Dial */}
                    {(() => {
                      const ussdAmount = calculatePrice(currentPlan.baseUSD).replace(/,/g, '');
                      const ussdCode = `*770*${bankDetails.accountNumber}*${ussdAmount}#`;
                      return (
                        <div className="space-y-1.5 pt-1 text-[11px] text-slate-400">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <span>💡 <strong>Fidelity Bank customers only:</strong> Dial <code className="text-amber-300 font-mono">{ussdCode}</code></span>
                            <button
                              type="button"
                              onClick={() => copyText(ussdCode, setCopiedUssd)}
                              className="text-amber-400 hover:underline flex items-center gap-1 font-semibold text-[11px] self-start sm:self-auto"
                            >
                              {copiedUssd ? 'USSD Copied!' : 'Copy USSD Code'}
                            </button>
                          </div>
                          <p className="text-slate-400">
                            Other banks: use your bank&apos;s app or USSD, choose Fidelity Bank, and enter this account number.
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  {/* MANDATORY PROOF OF PAYMENT SUBMISSION FORM */}
                  <div id="aura-submit-proof-section" className="p-4 rounded-2xl bg-slate-950 border-2 border-indigo-500/40 space-y-3.5">
                    <div className="flex items-center gap-2 text-indigo-300 font-bold text-xs pb-1 border-b border-slate-800">
                      <ShieldAlert className="w-4 h-4 text-amber-400" />
                      <span>Submit Proof of Payment (Required for Verification)</span>
                    </div>

                    <p className="text-[11px] text-slate-300">
                      Please enter your transfer receipt details and upload a screenshot so Okeke Chiemeria John can confirm receipt of funds in Fidelity Bank before VIP Pro access is activated.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                          Sender Account Full Name <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="text"
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          placeholder="e.g. Adeola Samuel / John Doe"
                          required
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-400"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                          Sending Bank <span className="text-rose-400">*</span>
                        </label>
                        <select
                          value={senderBank}
                          onChange={(e) => setSenderBank(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-400 cursor-pointer"
                        >
                          {POPULAR_BANKS.map((b) => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                        Bank Transaction Reference / Session ID <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={transactionRef}
                        onChange={(e) => setTransactionRef(e.target.value)}
                        placeholder="e.g. 000013241114210948000123456789"
                        required
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-indigo-400"
                      />
                    </div>

                    {/* Receipt File Upload */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                        Upload Transfer Receipt Screenshot or Debit Alert
                      </label>
                      <div className="flex items-center gap-3">
                        <label className="flex-1 cursor-pointer flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-900 border border-dashed border-slate-700 hover:border-indigo-500 text-xs text-slate-300 hover:text-white transition-all">
                          <Upload className="w-4 h-4 text-indigo-400" />
                          <span>{receiptFile ? receiptFile.name : 'Choose receipt screenshot (JPG, PNG, PDF)'}</span>
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            onChange={handleReceiptFileChange}
                            className="hidden"
                          />
                        </label>

                        {receiptPreview && (
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-700 shrink-0">
                            <img src={receiptPreview} alt="Receipt preview" className="w-full h-full object-cover" />
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                        Optional Note / WhatsApp Contact
                      </label>
                      <input
                        type="text"
                        value={transferNotes}
                        onChange={(e) => setTransferNotes(e.target.value)}
                        placeholder="e.g. Transfer completed from OPay mobile app"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-400"
                      />
                    </div>
                  </div>

                </div>
              )}

              {/* TAB 2: PAYSTACK HOSTED CARD CHECKOUT */}
              {SHOW_CARD_CHECKOUT && activePaymentTab === 'card' && (
                <div className="space-y-3.5 pt-2">
                  <div className="p-4 rounded-2xl bg-slate-950/90 border border-indigo-500/30 space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-slate-200 font-bold">
                      <span>Secure Paystack Card Checkout</span>
                      <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px]">
                        ₦{cardNgnPrice.toLocaleString()} NGN
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      You will be taken to Paystack&apos;s secure checkout page to pay <strong>₦{cardNgnPrice.toLocaleString()}</strong> for <strong>{currentPlan.name}</strong>. International Visa and Mastercard cards (USA, UK, EU, and worldwide) are supported and billed in NGN.
                    </p>
                    {!isNigeria && (
                      <p className="text-[11px] text-indigo-300 font-medium leading-relaxed">
                        about $5.99 / $8.99 / $73.99, charged in naira; your bank&apos;s rate and fees apply.
                      </p>
                    )}
                    {isAppMode && (
                      <p className="text-[11px] text-amber-300 leading-relaxed">
                        Checkout opens in your phone browser. Once payment succeeds, return to AuraAlarm and your VIP access will update automatically.
                      </p>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>AuraAlarm never sees or stores your card details. Pro unlocks automatically once Paystack confirms payment.</span>
                  </p>
                </div>
              )}

              {/* TAB 3: INTERNATIONAL SWIFT BANK WIRE (USD, EUR, GBP) */}
              {SHOW_LEGACY_PAYMENT_TABS && paymentTab === 'swift' && (
                <div className="space-y-3.5 pt-1">
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950/40 border border-cyan-500/30 text-xs space-y-3 shadow-lg">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs text-cyan-300 font-extrabold flex items-center gap-1.5">
                        <Landmark className="w-4 h-4 text-cyan-400" />
                        <span>Fidelity Bank International SWIFT Wire Wire</span>
                      </span>
                      <span className="text-[10px] bg-cyan-500/20 text-cyan-400 px-2 py-0.5 rounded-full font-bold border border-cyan-500/30">
                        USD / EUR / GBP Accepted
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Beneficiary Name</span>
                        <strong className="text-white">{bankDetails.accountName}</strong>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Bank Name</span>
                        <strong className="text-cyan-300">{bankDetails.bankName}</strong>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Account Number</span>
                        <strong className="text-amber-400 font-mono text-sm">{bankDetails.accountNumber}</strong>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">SWIFT / BIC Code</span>
                        <strong className="text-emerald-400 font-mono text-sm">FIDNNGLA</strong>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300">
                      <strong>Bank Address:</strong> Fidelity Place, 2 Kofo Abayomi Street, Victoria Island, Lagos, Nigeria • Sort Code: 070150003
                    </div>
                  </div>

                  {/* International Wire Proof Submission Form */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-cyan-500/40 space-y-3">
                    <div className="text-xs font-bold text-cyan-300 pb-1 border-b border-slate-800 flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Submit International Wire MT103 / Reference</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                          Sender Full Name / Country *
                        </label>
                        <input
                          type="text"
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          placeholder="e.g. John Smith (USA / UK)"
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                          Sending Bank & Currency *
                        </label>
                        <input
                          type="text"
                          value={senderBank}
                          onChange={(e) => setSenderBank(e.target.value)}
                          placeholder="e.g. Chase Bank ($ USD) / Barclays (£ GBP)"
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                        Wire Reference / MT103 Code *
                      </label>
                      <input
                        type="text"
                        value={transactionRef}
                        onChange={(e) => setTransactionRef(e.target.value)}
                        placeholder="e.g. WIRE-FED-20261119-9842"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                        Upload Wire Confirmation Document / PDF
                      </label>
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        onChange={handleReceiptFileChange}
                        className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:bg-slate-800 file:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: PAYPAL & GLOBAL DIGITAL WALLET (USD) */}
              {SHOW_LEGACY_PAYMENT_TABS && paymentTab === 'paypal' && (
                <div className="space-y-3.5 pt-1">
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950/40 border border-blue-500/30 text-xs space-y-3 shadow-lg">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs text-blue-300 font-extrabold flex items-center gap-1.5">
                        <Wallet className="w-4 h-4 text-blue-400" />
                        <span>PayPal Global Checkout (US Dollar $)</span>
                      </span>
                      <span className="text-[10px] bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full font-bold border border-blue-500/30">
                        Worldwide Accepted
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-blue-500/40 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-slate-400 block uppercase font-bold">PayPal Recipient Email</span>
                        <strong className="text-blue-300 font-mono text-sm">okeke12347@gmail.com</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText('okeke12347@gmail.com');
                          alert('PayPal email copied to clipboard!');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 text-xs font-bold"
                      >
                        Copy Email
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-300">
                      Send <strong>${calculatePrice(currentPlan.baseUSD)} USD</strong> directly to <strong>okeke12347@gmail.com</strong> via PayPal. Then enter your PayPal Transaction ID below for verification.
                    </p>
                  </div>

                  {/* PayPal Verification Submission */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-blue-500/40 space-y-3">
                    <div className="text-xs font-bold text-blue-300 pb-1 border-b border-slate-800 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-blue-400" />
                      <span>Submit PayPal Transaction Confirmation</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                          Your PayPal Name / Email *
                        </label>
                        <input
                          type="text"
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          placeholder="e.g. john.doe@gmail.com"
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                          PayPal Transaction ID / Receipt Ref *
                        </label>
                        <input
                          type="text"
                          value={transactionRef}
                          onChange={(e) => setTransactionRef(e.target.value)}
                          placeholder="e.g. 9XX1234567890123"
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                        Upload PayPal Screenshot (Optional)
                      </label>
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        onChange={handleReceiptFileChange}
                        className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:bg-slate-800 file:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <p className="text-xs text-rose-400 font-medium bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">
                  {errorMsg}
                </p>
              )}

              {/* 2. LINK THE RULES & REFUND POLICY */}
              {activePaymentTab !== 'card' && (
                <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2.5 text-xs">
                  <p className="text-[11px] text-slate-300">
                    <strong>Refund Policy:</strong> If you are not satisfied, email us at{' '}
                    <a href="mailto:okeke12347@gmail.com" className="text-indigo-400 underline">
                      okeke12347@gmail.com
                    </a>{' '}
                    within 7 days of payment for a refund.
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-slate-400">
                    <a href="/terms.html" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline hover:text-indigo-300">
                      Terms of Service
                    </a>
                    <span>•</span>
                    <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline hover:text-indigo-300">
                      Privacy Policy
                    </a>
                  </div>
                  <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer pt-1 select-none">
                    <input
                      type="checkbox"
                      checked={agreedToPaymentRules}
                      onChange={(e) => setAgreedToPaymentRules(e.target.checked)}
                      required
                      className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-950 text-amber-500 focus:ring-amber-500"
                    />
                    <span>I have read the Terms and Privacy Policy.</span>
                  </label>
                </div>
              )}

              {/* ACTION BUTTON */}
              {!user ? (
                <div className="p-4 rounded-2xl bg-indigo-950/60 border border-indigo-500/40 space-y-3 text-center">
                  <p className="text-xs sm:text-sm text-indigo-100 font-medium">
                    Creating an account starts your 7-day free trial (no card needed to start), or sign in to subscribe and save your VIP membership.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose?.();
                      onRequestAuth?.('Create an account to start your 7-day free trial — no card is needed to start.', 'register');
                    }}
                    className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-lg shadow-indigo-600/30"
                  >
                    <span>Sign in / Create account to subscribe</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ) : (
              <button
                type="button"
                onClick={activePaymentTab === 'card' ? handleProcessCardPayment : handleSubmitBankProof}
                disabled={isProcessing || (activePaymentTab !== 'card' && !agreedToPaymentRules)}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-extrabold text-sm shadow-xl shadow-amber-500/20 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? (
                  <span>{activePaymentTab === 'card' ? 'Redirecting to Paystack...' : 'Submitting Proof for Verification...'}</span>
                ) : (
                  <>
                    {activePaymentTab === 'card' ? <CreditCard className="w-4 h-4 stroke-[2.5]" /> : <Upload className="w-4 h-4 stroke-[2.5]" />}
                    <span>
                      {activePaymentTab === 'bank'
                        ? `Submit Proof of Payment for Verification (${displayPrice})`
                        : `Pay ₦${cardNgnPrice.toLocaleString()} by Card (Paystack)`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
              )}

              {SHOW_CARD_CHECKOUT && activePaymentTab === 'card' && (
                <p className="text-[11px] text-center text-slate-400">
                  {isNigeria
                    ? 'Billed in NGN. Your bank converts the amount.'
                    : "about $5.99 / $8.99 / $73.99, charged in naira; your bank's rate and fees apply."}
                </p>
              )}

              <div className="flex flex-col sm:flex-row items-center justify-between pt-1 text-[10px] text-slate-400 gap-2">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Manual Verification • Account: {bankDetails.accountName}
                </span>
                
                {onOpenAdmin && (
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="text-amber-400 hover:underline font-semibold"
                  >
                    Site Owner: Review Payment Proofs
                  </button>
                )}
              </div>
            </div>

          </div>
        )}

      </div>
    </BottomSheet>
  );
};
