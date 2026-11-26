'use client';

import { useParams } from 'next/navigation';
import ProtectedRoute from '../../../../components/ProtectedRoute';
import PracticeSession from '../../../../components/practice/PracticeSession';

const studentRoles = ['student'];

export default function LearnPracticePage() {
  const { subtopicId } = useParams();
  return (
    <ProtectedRoute roles={studentRoles}>
      <PracticeSession key={subtopicId} subtopicId={subtopicId} />
    </ProtectedRoute>
  );
}
