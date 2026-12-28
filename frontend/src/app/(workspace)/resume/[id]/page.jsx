import { redirect } from 'next/navigation';

export default async function ResumePage({ params }) {
  const { id } = await params;
  redirect('/?resume=' + encodeURIComponent(id));
}
