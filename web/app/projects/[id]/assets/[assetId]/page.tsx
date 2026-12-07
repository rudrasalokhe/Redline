'use client';
import { useParams } from 'next/navigation';
import { AssetReview } from '../../../../../components/asset-review';
export default function ReviewPage() {
  const { id, assetId } = useParams<{ id: string; assetId: string }>();
  return <AssetReview key={assetId} projectId={id} assetId={assetId} />;
}
