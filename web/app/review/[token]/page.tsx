'use client';
import { useParams } from 'next/navigation';
import { PublicReview } from '../../../components/public-review';
export default function ClientReviewPage() {
  const { token } = useParams<{ token: string }>();
  return <PublicReview key={token} token={token} />;
}
