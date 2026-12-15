'use client';

import * as React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from "@/lib/utils";

interface Option {
  value: string;
  label: string;
}

interface MemoizedSelectProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  options: Option[];
  required?: boolean;
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
}

export const MemoizedSelect = React.memo(function MemoizedSelect({
  id,
  value,
  onValueChange,
  placeholder,
  options,
  required,
  disabled,
  className,
  contentClassName,
}: MemoizedSelectProps) {
  return (
    <Select onValueChange={onValueChange} value={value} required={required} disabled={disabled}>
      <SelectTrigger id={id} className={cn("min-h-[2.25rem] items-center", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}, (prevProps, nextProps) => {
  return (
    prevProps.id === nextProps.id &&
    prevProps.value === nextProps.value &&
    prevProps.placeholder === nextProps.placeholder &&
    prevProps.required === nextProps.required &&
    prevProps.disabled === nextProps.disabled &&
    prevProps.className === nextProps.className &&
    prevProps.contentClassName === nextProps.contentClassName &&
    JSON.stringify(prevProps.options) === JSON.stringify(nextProps.options)
  );
});
