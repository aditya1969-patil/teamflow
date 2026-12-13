import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { VerifyOtpPage } from '@/pages/AuthPages';

const { verifyOtp, resendOtp } = vi.hoisted(() => ({
  verifyOtp: vi.fn(() => ({ unwrap: () => Promise.resolve({ accessToken: 'tok', user: { id: 'u1', name: 'Alex Rivera', email: 'alex@test.dev' } }) })),
  resendOtp: vi.fn(() => ({ unwrap: () => Promise.resolve({ status: 'otp_sent' }) })),
}));

vi.mock('@/store/api', () => {
  const mutation = () => [vi.fn(() => ({ unwrap: () => Promise.resolve({}) })), { isLoading: false }];
  return {
    useLoginMutation: mutation,
    useRegisterMutation: mutation,
    useVerifyOtpMutation: () => [verifyOtp, { isLoading: false }],
    useResendOtpMutation: () => [resendOtp, { isLoading: false }],
    useForgotPasswordMutation: mutation,
    useResetPasswordMutation: mutation,
    useVerifyEmailMutation: mutation,
    useAcceptInviteMutation: mutation,
  };
});

vi.mock('@/store', () => ({
  useAppDispatch: () => vi.fn(),
  useAppSelector: (sel: (s: unknown) => unknown) => sel({ ui: { theme: 'light' }, auth: { user: null } }),
}));

function renderOtp(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/verify-otp" element={<VerifyOtpPage />} />
        <Route path="/app/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('VerifyOtpPage', () => {
  it('renders the 6-digit input, email, and resend countdown after registration', () => {
    renderOtp('/verify-otp?email=alex%40test.dev&sent=1');
    expect(screen.getByText('Verify your email')).toBeInTheDocument();
    expect(screen.getByText(/alex@test\.dev/)).toBeInTheDocument();
    for (let i = 1; i <= 6; i += 1) {
      expect(screen.getByLabelText(`Digit ${i} of 6`)).toBeInTheDocument();
    }
    expect(screen.getByText(/resend available in/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /verify and continue/i })).toBeDisabled();
  });

  it('auto-submits when all 6 digits are entered and navigates to the dashboard', async () => {
    renderOtp('/verify-otp?email=alex%40test.dev&sent=1');
    '123456'.split('').forEach((digit, i) => {
      fireEvent.change(screen.getByLabelText(`Digit ${i + 1} of 6`), { target: { value: digit } });
    });
    await waitFor(() => expect(verifyOtp).toHaveBeenCalledWith({ email: 'alex@test.dev', otp: '123456' }));
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
  });

  it('offers immediate resend when arriving from a blocked login (no sent flag)', async () => {
    renderOtp('/verify-otp?email=alex%40test.dev');
    const resend = screen.getByRole('button', { name: /resend otp/i });
    fireEvent.click(resend);
    await waitFor(() => expect(resendOtp).toHaveBeenCalledWith({ email: 'alex@test.dev' }));
    expect(await screen.findByText(/resend available in/i)).toBeInTheDocument();
  });
});
