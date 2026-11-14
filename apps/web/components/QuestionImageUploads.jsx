'use client';

import { createContext } from 'react';

// The question form tracks pending uploads to prevent saving incomplete content.
export const QuestionImageUploads = createContext({ start: () => {}, end: () => {} });
