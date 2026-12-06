'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { createPriceAlert } from '@/services/price-tracking.service';

type PriceAlertFormProps = {
	productId: string;
	currentPrice: number;
	onAlertCreated?: () => void;
};

type AlertState = 'idle' | 'loading' | 'success' | 'error';

export function PriceAlertForm({ productId, currentPrice, onAlertCreated }: PriceAlertFormProps) {
	const { user } = useAuth();
	const defaultTarget = Math.max(1, Math.min(Math.max(1, currentPrice - 1), Math.round(currentPrice * 0.9)));

	const [state, setState] = useState<AlertState>('idle');
	const [email, setEmail] = useState(user?.email || '');
	const [targetPrice, setTargetPrice] = useState(defaultTarget);
	const [message, setMessage] = useState('');
	const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		if (user?.email) {
			setEmail((prev) => prev || user.email || '');
		}
	}, [user?.email]);

	useEffect(() => {
		setTargetPrice(Math.max(1, Math.min(Math.max(1, currentPrice - 1), Math.round(currentPrice * 0.9))));
	}, [currentPrice]);

	useEffect(() => {
		return () => {
			if (resetTimerRef.current) {
				clearTimeout(resetTimerRef.current);
			}
		};
	}, []);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();

		if (!email.trim()) {
			setMessage('Please enter your email');
			setState('error');
			return;
		}

		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
			setMessage('Please enter a valid email');
			setState('error');
			return;
		}

		if (!targetPrice || targetPrice <= 0) {
			setMessage('Target price must be greater than 0');
			setState('error');
			return;
		}

		if (targetPrice >= currentPrice) {
			setMessage('Target price must be lower than current price');
			setState('error');
			return;
		}

		try {
			setState('loading');
			setMessage('');

			const response = await createPriceAlert({
				productId,
				userEmail: email.toLowerCase().trim(),
				targetPrice,
			});

			if (response) {
				setState('success');
				setMessage("Alert created! You'll be notified when the price reaches your target.");
				setTargetPrice(Math.max(1, Math.round(currentPrice * 0.9)));

				resetTimerRef.current = setTimeout(() => {
					setState('idle');
					setMessage('');
					onAlertCreated?.();
				}, 3000);
			}
		} catch (err) {
			setState('error');
			const errorMsg = err instanceof Error ? err.message : 'Failed to create alert';
			setMessage(errorMsg);
		}
	};

	const savings = Math.max(0, currentPrice - targetPrice);

	return (
		<div className="rounded-[22px] border border-white/10 bg-[#2b2b2b] p-3.5 text-[#f6f3ec] shadow-[0_12px_32px_-24px_rgba(0,0,0,0.65)] sm:p-4">
			<p className="text-[11px] uppercase tracking-[0.18em] text-[#d8d4cb]/75 sm:text-xs sm:tracking-[0.22em]">Price Alert</p>
			<p className="mt-2 text-[13px] text-[#efece4] sm:text-sm">Set your target and we’ll notify you the moment the price drops below it.</p>

			<form onSubmit={handleSubmit} className="mt-3 space-y-2.5 sm:space-y-3">
				<div>
					<label htmlFor="alert-email" className="block text-[11px] font-medium text-[#f6f3ec] sm:text-xs">
						Email
					</label>
					<input
						id="alert-email"
						type="email"
						placeholder="you@example.com"
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						disabled={state === 'loading' || state === 'success'}
						className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#1f1f1f] px-3 py-2.5 text-sm text-[#f6f3ec] placeholder:text-[#9c9587] transition focus:border-[#78cbb6] focus:outline-none disabled:opacity-50"
					/>
				</div>

				<div>
					<label htmlFor="alert-price" className="block text-[11px] font-medium text-[#f6f3ec] sm:text-xs">
						Target Price (Rs)
						<span className="mt-1 block text-[#d8d4cb]/70 sm:float-right sm:mt-0 sm:inline">Current: Rs {currentPrice.toLocaleString('en-IN')}</span>
					</label>
					<input
						id="alert-price"
						type="number"
						placeholder="Enter target price"
						value={targetPrice}
						onChange={(e) => setTargetPrice(parseInt(e.target.value, 10) || 0)}
						disabled={state === 'loading' || state === 'success'}
						min="1"
						max={Math.max(1, currentPrice - 1)}
						className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#1f1f1f] px-3 py-2.5 text-sm text-[#f6f3ec] placeholder:text-[#9c9587] transition focus:border-[#78cbb6] focus:outline-none disabled:opacity-50"
					/>
					<p className="mt-1 text-[11px] text-[#d8d4cb]/70 sm:text-xs">
						You’ll save: <span className="font-semibold text-[#86e3c8]">Rs {savings.toLocaleString('en-IN')}</span>
					</p>
				</div>

				<button
					type="submit"
					disabled={state === 'loading' || state === 'success' || currentPrice <= 1}
					className={`w-full rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
						state === 'success'
							? 'bg-[#dff5ee] text-[#1f5449]'
							: state === 'loading'
								? 'bg-[#c65b39] text-white'
								: 'bg-[#e4572e] text-white hover:bg-[#c94a23]'
					} disabled:cursor-not-allowed`}
				>
					{state === 'loading' ? 'Setting Alert...' : state === 'success' ? '✓ Alert Set!' : 'Set Alert'}
				</button>

				{message && (
					<div
						className={`rounded-md px-3 py-2 text-xs font-medium ${
							state === 'success'
								? 'bg-[#dff5ee] text-[#1f5449]'
								: 'bg-[#4a2520] text-[#ffd1c6]'
						}`}
					>
						{message}
					</div>
				)}
			</form>
		</div>
	);
}
