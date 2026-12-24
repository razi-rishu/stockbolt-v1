// Generated from the database by: npm run db:types. Do not edit by hand.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Lets createClient pick the right options by itself.
  __InternalSupabase: { PostgrestVersion: '14.5' };

  public: {
    Tables: {
      amortization_entries: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          journal_entry_id: string | null;
          period_end: string;
          period_index: number;
          remaining_after: number;
          reversed_at: string | null;
          reversed_je_id: string | null;
          schedule_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          period_end: string;
          period_index: number;
          remaining_after: number;
          reversed_at?: string | null;
          reversed_je_id?: string | null;
          schedule_id: string;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          period_end?: string;
          period_index?: number;
          remaining_after?: number;
          reversed_at?: string | null;
          reversed_je_id?: string | null;
          schedule_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'amortization_entries_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'amortization_entries_schedule_id_fkey';
            columns: ['schedule_id'];
            isOneToOne: false;
            referencedRelation: 'amortization_schedules';
            referencedColumns: ['id'];
          },
        ];
      };
      amortization_schedules: {
        Row: {
          amortized_amount: number;
          bs_account_code: string;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          company_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          last_period_end: string | null;
          name: string;
          notes: string | null;
          periods: number;
          periods_posted: number;
          pl_account_code: string;
          reference: string | null;
          start_date: string;
          status: string;
          total_amount: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amortized_amount?: number;
          bs_account_code: string;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          company_id: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          last_period_end?: string | null;
          name: string;
          notes?: string | null;
          periods: number;
          periods_posted?: number;
          pl_account_code: string;
          reference?: string | null;
          start_date: string;
          status?: string;
          total_amount: number;
          updated_at?: string;
        };
        Update: {
          amortized_amount?: number;
          bs_account_code?: string;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          company_id?: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          last_period_end?: string | null;
          name?: string;
          notes?: string | null;
          periods?: number;
          periods_posted?: number;
          pl_account_code?: string;
          reference?: string | null;
          start_date?: string;
          status?: string;
          total_amount?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'amortization_schedules_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'amortization_schedules_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
        ];
      };
      api_keys: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          expires_at: string | null;
          id: string;
          key_hash: string;
          key_prefix: string;
          last_used_at: string | null;
          name: string;
          revoked_at: string | null;
          scopes: string[];
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          id?: string;
          key_hash: string;
          key_prefix: string;
          last_used_at?: string | null;
          name: string;
          revoked_at?: string | null;
          scopes?: string[];
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          id?: string;
          key_hash?: string;
          key_prefix?: string;
          last_used_at?: string | null;
          name?: string;
          revoked_at?: string | null;
          scopes?: string[];
        };
        Relationships: [
          {
            foreignKeyName: 'api_keys_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'api_keys_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      api_rate_buckets: {
        Row: {
          api_key_id: string;
          bucket: string;
          n: number;
        };
        ComputedFields: never;
        Insert: {
          api_key_id: string;
          bucket: string;
          n?: number;
        };
        Update: {
          api_key_id?: string;
          bucket?: string;
          n?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'api_rate_buckets_api_key_id_fkey';
            columns: ['api_key_id'];
            isOneToOne: false;
            referencedRelation: 'api_keys';
            referencedColumns: ['id'];
          },
        ];
      };
      api_request_log: {
        Row: {
          api_key_id: string | null;
          company_id: string;
          created_at: string;
          duration_ms: number | null;
          id: string;
          ip: string | null;
          method: string;
          path: string;
          status_code: number | null;
        };
        ComputedFields: never;
        Insert: {
          api_key_id?: string | null;
          company_id: string;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          ip?: string | null;
          method: string;
          path: string;
          status_code?: number | null;
        };
        Update: {
          api_key_id?: string | null;
          company_id?: string;
          created_at?: string;
          duration_ms?: number | null;
          id?: string;
          ip?: string | null;
          method?: string;
          path?: string;
          status_code?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'api_request_log_api_key_id_fkey';
            columns: ['api_key_id'];
            isOneToOne: false;
            referencedRelation: 'api_keys';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'api_request_log_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      applied_migrations: {
        Row: {
          applied_at: string;
          name: string;
          note: string | null;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          applied_at?: string;
          name: string;
          note?: string | null;
          version: string;
        };
        Update: {
          applied_at?: string;
          name?: string;
          note?: string | null;
          version?: string;
        };
        Relationships: [];
      };
      approval_authorities: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          doc_type: string;
          employee_id: string;
          id: string;
          max_amount: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          doc_type: string;
          employee_id: string;
          id?: string;
          max_amount?: number | null;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          doc_type?: string;
          employee_id?: string;
          id?: string;
          max_amount?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'approval_authorities_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_authorities_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      approval_requests: {
        Row: {
          amount_base: number;
          amount_doc: number | null;
          assignee_employee_id: string | null;
          company_id: string;
          confirm_args: NonNullable<Json>;
          created_at: string;
          currency: string | null;
          decided_at: string | null;
          decided_by_user: string | null;
          doc_id: string;
          doc_number: string | null;
          doc_type: string;
          id: string;
          note: string | null;
          status: string;
          submitted_by_employee: string | null;
          submitted_by_user: string | null;
          updated_at: string;
          _approval_confirm: undefined | null;
          _approval_post_journal: undefined | null;
        };
        ComputedFields: '_approval_confirm' | '_approval_post_journal';
        Insert: {
          amount_base?: number;
          amount_doc?: number | null;
          assignee_employee_id?: string | null;
          company_id: string;
          confirm_args?: NonNullable<Json>;
          created_at?: string;
          currency?: string | null;
          decided_at?: string | null;
          decided_by_user?: string | null;
          doc_id: string;
          doc_number?: string | null;
          doc_type: string;
          id?: string;
          note?: string | null;
          status?: string;
          submitted_by_employee?: string | null;
          submitted_by_user?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_base?: number;
          amount_doc?: number | null;
          assignee_employee_id?: string | null;
          company_id?: string;
          confirm_args?: NonNullable<Json>;
          created_at?: string;
          currency?: string | null;
          decided_at?: string | null;
          decided_by_user?: string | null;
          doc_id?: string;
          doc_number?: string | null;
          doc_type?: string;
          id?: string;
          note?: string | null;
          status?: string;
          submitted_by_employee?: string | null;
          submitted_by_user?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'approval_requests_assignee_employee_id_fkey';
            columns: ['assignee_employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_requests_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_requests_submitted_by_employee_fkey';
            columns: ['submitted_by_employee'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      approval_rules: {
        Row: {
          company_id: string;
          created_at: string;
          doc_type: string;
          enabled: boolean;
          min_amount: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          doc_type: string;
          enabled?: boolean;
          min_amount?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          doc_type?: string;
          enabled?: boolean;
          min_amount?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'approval_rules_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      approval_steps: {
        Row: {
          action: string;
          amount_base: number | null;
          by_employee: string | null;
          by_user: string | null;
          company_id: string;
          created_at: string;
          doc_id: string;
          doc_type: string;
          id: string;
          note: string | null;
          request_id: string | null;
          to_employee: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          amount_base?: number | null;
          by_employee?: string | null;
          by_user?: string | null;
          company_id: string;
          created_at?: string;
          doc_id: string;
          doc_type: string;
          id?: string;
          note?: string | null;
          request_id?: string | null;
          to_employee?: string | null;
        };
        Update: {
          action?: string;
          amount_base?: number | null;
          by_employee?: string | null;
          by_user?: string | null;
          company_id?: string;
          created_at?: string;
          doc_id?: string;
          doc_type?: string;
          id?: string;
          note?: string | null;
          request_id?: string | null;
          to_employee?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'approval_steps_by_employee_fkey';
            columns: ['by_employee'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_steps_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_steps_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'approval_requests';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'approval_steps_to_employee_fkey';
            columns: ['to_employee'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      attachments: {
        Row: {
          company_id: string;
          created_at: string;
          entity_id: string;
          entity_type: string;
          file_name: string;
          file_size: number | null;
          file_url: string;
          id: string;
          mime_type: string | null;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          entity_id: string;
          entity_type: string;
          file_name: string;
          file_size?: number | null;
          file_url: string;
          id?: string;
          mime_type?: string | null;
          uploaded_by?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          file_name?: string;
          file_size?: number | null;
          file_url?: string;
          id?: string;
          mime_type?: string | null;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'attachments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attachments_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          company_id: string;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          id: string;
          metadata: Json | null;
          new_data: Json | null;
          old_data: Json | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          company_id: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          metadata?: Json | null;
          new_data?: Json | null;
          old_data?: Json | null;
          user_id?: string | null;
        };
        Update: {
          action?: string;
          company_id?: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          metadata?: Json | null;
          new_data?: Json | null;
          old_data?: Json | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'audit_logs_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audit_logs_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      bank_accounts: {
        Row: {
          account_number: string | null;
          account_type: string;
          bank_name: string | null;
          branch: string | null;
          coa_account_id: string;
          company_id: string;
          created_at: string;
          currency: string;
          iban: string | null;
          id: string;
          is_active: boolean;
          is_default: boolean;
          name: string;
          name_ar: string | null;
          opening_balance: number;
          opening_balance_date: string | null;
          swift_code: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string | null;
          account_type: string;
          bank_name?: string | null;
          branch?: string | null;
          coa_account_id: string;
          company_id: string;
          created_at?: string;
          currency: string;
          iban?: string | null;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          name: string;
          name_ar?: string | null;
          opening_balance?: number;
          opening_balance_date?: string | null;
          swift_code?: string | null;
          updated_at?: string;
        };
        Update: {
          account_number?: string | null;
          account_type?: string;
          bank_name?: string | null;
          branch?: string | null;
          coa_account_id?: string;
          company_id?: string;
          created_at?: string;
          currency?: string;
          iban?: string | null;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          name?: string;
          name_ar?: string | null;
          opening_balance?: number;
          opening_balance_date?: string | null;
          swift_code?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bank_accounts_coa_account_id_fkey';
            columns: ['coa_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_accounts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      bank_reconciliations: {
        Row: {
          bank_account_id: string;
          company_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          line_count: number;
          locked_at: string | null;
          locked_by: string | null;
          notes: string | null;
          outstanding_amount: number;
          reconciled_book_balance: number;
          statement_closing_balance: number;
          statement_end_date: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          bank_account_id: string;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          line_count: number;
          locked_at?: string | null;
          locked_by?: string | null;
          notes?: string | null;
          outstanding_amount: number;
          reconciled_book_balance: number;
          statement_closing_balance: number;
          statement_end_date: string;
          status?: string;
        };
        Update: {
          bank_account_id?: string;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          line_count?: number;
          locked_at?: string | null;
          locked_by?: string | null;
          notes?: string | null;
          outstanding_amount?: number;
          reconciled_book_balance?: number;
          statement_closing_balance?: number;
          statement_end_date?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bank_reconciliations_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_reconciliations_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_reconciliations_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_reconciliations_locked_by_fkey';
            columns: ['locked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      bank_transfers: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          date: string;
          from_account_id: string;
          id: string;
          notes: string | null;
          reference: string | null;
          status: string;
          to_account_id: string;
          transfer_number: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          company_id: string;
          created_at?: string;
          date: string;
          from_account_id: string;
          id?: string;
          notes?: string | null;
          reference?: string | null;
          status?: string;
          to_account_id: string;
          transfer_number: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          date?: string;
          from_account_id?: string;
          id?: string;
          notes?: string | null;
          reference?: string | null;
          status?: string;
          to_account_id?: string;
          transfer_number?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bank_transfers_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_transfers_from_account_id_fkey';
            columns: ['from_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'bank_transfers_to_account_id_fkey';
            columns: ['to_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      billing_addresses: {
        Row: {
          address: string | null;
          city: string | null;
          company_id: string;
          company_name: string | null;
          country: string | null;
          created_at: string;
          email: string | null;
          id: string;
          phone: string | null;
          postal_code: string | null;
          state: string | null;
          tax_number: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          city?: string | null;
          company_id: string;
          company_name?: string | null;
          country?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          phone?: string | null;
          postal_code?: string | null;
          state?: string | null;
          tax_number?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          city?: string | null;
          company_id?: string;
          company_name?: string | null;
          country?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          phone?: string | null;
          postal_code?: string | null;
          state?: string | null;
          tax_number?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'billing_addresses_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      billing_settings: {
        Row: {
          enforcement: boolean;
          grace_days: number;
          id: number;
          updated_at: string;
          warn_days: number;
        };
        ComputedFields: never;
        Insert: {
          enforcement?: boolean;
          grace_days?: number;
          id?: number;
          updated_at?: string;
          warn_days?: number;
        };
        Update: {
          enforcement?: boolean;
          grace_days?: number;
          id?: number;
          updated_at?: string;
          warn_days?: number;
        };
        Relationships: [];
      };
      branches: {
        Row: {
          address: string | null;
          code: string;
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_default: boolean;
          manager_employee_id: string | null;
          name: string;
          name_ar: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          code: string;
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          manager_employee_id?: string | null;
          name: string;
          name_ar?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          code?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          manager_employee_id?: string | null;
          name?: string;
          name_ar?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'branches_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'branches_manager_employee_id_fkey';
            columns: ['manager_employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      brands: {
        Row: {
          company_id: string;
          country: string | null;
          created_at: string;
          description: string | null;
          external_ref: string | null;
          external_source: string | null;
          id: string;
          is_active: boolean;
          logo_url: string | null;
          manufacturer: string | null;
          name: string;
          name_ar: string | null;
          sku_code: string | null;
          updated_at: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          country?: string | null;
          created_at?: string;
          description?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          manufacturer?: string | null;
          name: string;
          name_ar?: string | null;
          sku_code?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          company_id?: string;
          country?: string | null;
          created_at?: string;
          description?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          manufacturer?: string | null;
          name?: string;
          name_ar?: string | null;
          sku_code?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'brands_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      categories: {
        Row: {
          company_id: string;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          external_ref: string | null;
          external_source: string | null;
          icon: string | null;
          id: string;
          image_url: string | null;
          is_active: boolean;
          name: string;
          name_ar: string | null;
          parent_id: string | null;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          icon?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          name: string;
          name_ar?: string | null;
          parent_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          icon?: string | null;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          name?: string;
          name_ar?: string | null;
          parent_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'categories_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'categories_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      chart_of_accounts: {
        Row: {
          code: string;
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_system: boolean;
          name: string;
          name_ar: string | null;
          parent_id: string | null;
          sub_type: string | null;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          name: string;
          name_ar?: string | null;
          parent_id?: string | null;
          sub_type?: string | null;
          type: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          name?: string;
          name_ar?: string | null;
          parent_id?: string | null;
          sub_type?: string | null;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'chart_of_accounts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'chart_of_accounts_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      companies: {
        Row: {
          address: string | null;
          address_ar: string | null;
          address_building_number: string | null;
          address_district: string | null;
          address_postal: string | null;
          address_street: string | null;
          allow_future_dating: boolean;
          allow_negative_stock: boolean;
          base_currency: string;
          branch_restriction_enabled: boolean;
          city: string | null;
          cogs_deferral_enabled: boolean;
          costing_method: string;
          country_code: string;
          created_at: string;
          credit_limit_mode: string;
          currency: string;
          currency_display: string | null;
          email: string | null;
          emirate_code: string | null;
          employee_code_digits: number;
          employee_code_prefix: string;
          employee_code_start: number;
          fiscal_year_start: string;
          id: string;
          incorporation_date: string | null;
          is_tax_registered: boolean;
          legal_form: string | null;
          legal_name: string | null;
          logo_url: string | null;
          mol_establishment_id: string | null;
          name: string;
          name_ar: string | null;
          om_zone_code: string | null;
          peppol_endpoint_id: string | null;
          period_lock_date: string | null;
          phone: string | null;
          prices_inclusive_of_tax: boolean;
          print_config: NonNullable<Json>;
          projects_enabled: boolean;
          registration_authority: string | null;
          registration_number: string | null;
          registration_type: string | null;
          rounding_step: number;
          state: string | null;
          tax_filing_frequency: string;
          tax_id: string | null;
          updated_at: string;
          wps_routing_code: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          address_ar?: string | null;
          address_building_number?: string | null;
          address_district?: string | null;
          address_postal?: string | null;
          address_street?: string | null;
          allow_future_dating?: boolean;
          allow_negative_stock?: boolean;
          base_currency: string;
          branch_restriction_enabled?: boolean;
          city?: string | null;
          cogs_deferral_enabled?: boolean;
          costing_method?: string;
          country_code: string;
          created_at?: string;
          credit_limit_mode?: string;
          currency: string;
          currency_display?: string | null;
          email?: string | null;
          emirate_code?: string | null;
          employee_code_digits?: number;
          employee_code_prefix?: string;
          employee_code_start?: number;
          fiscal_year_start?: string;
          id?: string;
          incorporation_date?: string | null;
          is_tax_registered?: boolean;
          legal_form?: string | null;
          legal_name?: string | null;
          logo_url?: string | null;
          mol_establishment_id?: string | null;
          name: string;
          name_ar?: string | null;
          om_zone_code?: string | null;
          peppol_endpoint_id?: string | null;
          period_lock_date?: string | null;
          phone?: string | null;
          prices_inclusive_of_tax?: boolean;
          print_config?: NonNullable<Json>;
          projects_enabled?: boolean;
          registration_authority?: string | null;
          registration_number?: string | null;
          registration_type?: string | null;
          rounding_step?: number;
          state?: string | null;
          tax_filing_frequency?: string;
          tax_id?: string | null;
          updated_at?: string;
          wps_routing_code?: string | null;
        };
        Update: {
          address?: string | null;
          address_ar?: string | null;
          address_building_number?: string | null;
          address_district?: string | null;
          address_postal?: string | null;
          address_street?: string | null;
          allow_future_dating?: boolean;
          allow_negative_stock?: boolean;
          base_currency?: string;
          branch_restriction_enabled?: boolean;
          city?: string | null;
          cogs_deferral_enabled?: boolean;
          costing_method?: string;
          country_code?: string;
          created_at?: string;
          credit_limit_mode?: string;
          currency?: string;
          currency_display?: string | null;
          email?: string | null;
          emirate_code?: string | null;
          employee_code_digits?: number;
          employee_code_prefix?: string;
          employee_code_start?: number;
          fiscal_year_start?: string;
          id?: string;
          incorporation_date?: string | null;
          is_tax_registered?: boolean;
          legal_form?: string | null;
          legal_name?: string | null;
          logo_url?: string | null;
          mol_establishment_id?: string | null;
          name?: string;
          name_ar?: string | null;
          om_zone_code?: string | null;
          peppol_endpoint_id?: string | null;
          period_lock_date?: string | null;
          phone?: string | null;
          prices_inclusive_of_tax?: boolean;
          print_config?: NonNullable<Json>;
          projects_enabled?: boolean;
          registration_authority?: string | null;
          registration_number?: string | null;
          registration_type?: string | null;
          rounding_step?: number;
          state?: string | null;
          tax_filing_frequency?: string;
          tax_id?: string | null;
          updated_at?: string;
          wps_routing_code?: string | null;
        };
        Relationships: [];
      };
      company_configurations: {
        Row: {
          activity_keys: string[];
          company_id: string;
          configured_by: string | null;
          created_at: string;
          enabled_modules: string[];
          primary_activity_key: string;
          taxonomy_version: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activity_keys: string[];
          company_id: string;
          configured_by?: string | null;
          created_at?: string;
          enabled_modules: string[];
          primary_activity_key: string;
          taxonomy_version: string;
          updated_at?: string;
        };
        Update: {
          activity_keys?: string[];
          company_id?: string;
          configured_by?: string | null;
          created_at?: string;
          enabled_modules?: string[];
          primary_activity_key?: string;
          taxonomy_version?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'company_configurations_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'company_configurations_configured_by_fkey';
            columns: ['configured_by'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      company_invites: {
        Row: {
          accepted_at: string | null;
          company_id: string;
          created_at: string;
          email: string;
          id: string;
          invited_by: string | null;
          role: string;
          status: string;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          company_id: string;
          created_at?: string;
          email: string;
          id?: string;
          invited_by?: string | null;
          role: string;
          status?: string;
          token?: string;
        };
        Update: {
          accepted_at?: string | null;
          company_id?: string;
          created_at?: string;
          email?: string;
          id?: string;
          invited_by?: string | null;
          role?: string;
          status?: string;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'company_invites_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'company_invites_invited_by_fkey';
            columns: ['invited_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      contacts: {
        Row: {
          address_building_number: string | null;
          address_city: string | null;
          address_country: string | null;
          address_district: string | null;
          address_postal: string | null;
          address_state: string | null;
          address_street: string | null;
          area_id: string | null;
          billing_address_ar: string | null;
          buyer_type: string;
          code: string | null;
          company_id: string;
          contact_person_email: string | null;
          contact_person_name: string | null;
          contact_person_phone: string | null;
          country_code: string | null;
          created_at: string;
          credit_limit: number;
          currency: string;
          default_price_level_id: string | null;
          email: string | null;
          emirate_code: string | null;
          id: string;
          is_active: boolean;
          is_free_zone: boolean;
          is_walk_in: boolean;
          lower_deduction_rate: number | null;
          mobile: string | null;
          msme_category: string | null;
          name: string;
          name_ar: string | null;
          notes: string | null;
          om_zone_code: string | null;
          pan: string | null;
          payable_account_code: string | null;
          payment_terms_days: number;
          peppol_endpoint_id: string | null;
          phone: string | null;
          place_of_supply_code: string | null;
          region_id: string | null;
          tax_id: string | null;
          tds_deductee_type: string;
          tds_section_code: string | null;
          type: string;
          udyam_number: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_building_number?: string | null;
          address_city?: string | null;
          address_country?: string | null;
          address_district?: string | null;
          address_postal?: string | null;
          address_state?: string | null;
          address_street?: string | null;
          area_id?: string | null;
          billing_address_ar?: string | null;
          buyer_type?: string;
          code?: string | null;
          company_id: string;
          contact_person_email?: string | null;
          contact_person_name?: string | null;
          contact_person_phone?: string | null;
          country_code?: string | null;
          created_at?: string;
          credit_limit?: number;
          currency: string;
          default_price_level_id?: string | null;
          email?: string | null;
          emirate_code?: string | null;
          id?: string;
          is_active?: boolean;
          is_free_zone?: boolean;
          is_walk_in?: boolean;
          lower_deduction_rate?: number | null;
          mobile?: string | null;
          msme_category?: string | null;
          name: string;
          name_ar?: string | null;
          notes?: string | null;
          om_zone_code?: string | null;
          pan?: string | null;
          payable_account_code?: string | null;
          payment_terms_days?: number;
          peppol_endpoint_id?: string | null;
          phone?: string | null;
          place_of_supply_code?: string | null;
          region_id?: string | null;
          tax_id?: string | null;
          tds_deductee_type?: string;
          tds_section_code?: string | null;
          type: string;
          udyam_number?: string | null;
          updated_at?: string;
        };
        Update: {
          address_building_number?: string | null;
          address_city?: string | null;
          address_country?: string | null;
          address_district?: string | null;
          address_postal?: string | null;
          address_state?: string | null;
          address_street?: string | null;
          area_id?: string | null;
          billing_address_ar?: string | null;
          buyer_type?: string;
          code?: string | null;
          company_id?: string;
          contact_person_email?: string | null;
          contact_person_name?: string | null;
          contact_person_phone?: string | null;
          country_code?: string | null;
          created_at?: string;
          credit_limit?: number;
          currency?: string;
          default_price_level_id?: string | null;
          email?: string | null;
          emirate_code?: string | null;
          id?: string;
          is_active?: boolean;
          is_free_zone?: boolean;
          is_walk_in?: boolean;
          lower_deduction_rate?: number | null;
          mobile?: string | null;
          msme_category?: string | null;
          name?: string;
          name_ar?: string | null;
          notes?: string | null;
          om_zone_code?: string | null;
          pan?: string | null;
          payable_account_code?: string | null;
          payment_terms_days?: number;
          peppol_endpoint_id?: string | null;
          phone?: string | null;
          place_of_supply_code?: string | null;
          region_id?: string | null;
          tax_id?: string | null;
          tds_deductee_type?: string;
          tds_section_code?: string | null;
          type?: string;
          udyam_number?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'contacts_area_id_fkey';
            columns: ['area_id'];
            isOneToOne: false;
            referencedRelation: 'geographic_areas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'contacts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'contacts_default_price_level_id_fkey';
            columns: ['default_price_level_id'];
            isOneToOne: false;
            referencedRelation: 'price_levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'contacts_region_id_fkey';
            columns: ['region_id'];
            isOneToOne: false;
            referencedRelation: 'geographic_regions';
            referencedColumns: ['id'];
          },
        ];
      };
      credit_note_items: {
        Row: {
          base_quantity: number | null;
          condition: string;
          cost_at_sale: number | null;
          created_at: string;
          credit_note_id: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          invoice_item_id: string | null;
          line_subtotal: number;
          line_total: number;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          restock_warehouse_id: string | null;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          condition?: string;
          cost_at_sale?: number | null;
          created_at?: string;
          credit_note_id: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          invoice_item_id?: string | null;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          restock_warehouse_id?: string | null;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price: number;
        };
        Update: {
          base_quantity?: number | null;
          condition?: string;
          cost_at_sale?: number | null;
          created_at?: string;
          credit_note_id?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          invoice_item_id?: string | null;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          restock_warehouse_id?: string | null;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'credit_note_items_credit_note_id_fkey';
            columns: ['credit_note_id'];
            isOneToOne: false;
            referencedRelation: 'credit_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_note_items_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_note_items_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_invoice_line_returnable';
            referencedColumns: ['invoice_item_id'];
          },
          {
            foreignKeyName: 'credit_note_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_note_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_note_items_restock_warehouse_id_fkey';
            columns: ['restock_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_note_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      credit_notes: {
        Row: {
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          credit_note_number: string;
          currency: string;
          date: string;
          discount_amount: number;
          exchange_rate: number;
          id: string;
          linked_invoice_id: string | null;
          notes: string | null;
          reason: string | null;
          restock: boolean;
          restocking_fee: number;
          round_off_amount: number;
          salesperson_id: string | null;
          status: string;
          subtotal: number;
          tax_amount: number;
          total_amount: number;
          updated_at: string;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          credit_note_number: string;
          currency: string;
          date: string;
          discount_amount?: number;
          exchange_rate?: number;
          id?: string;
          linked_invoice_id?: string | null;
          notes?: string | null;
          reason?: string | null;
          restock?: boolean;
          restocking_fee?: number;
          round_off_amount?: number;
          salesperson_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          credit_note_number?: string;
          currency?: string;
          date?: string;
          discount_amount?: number;
          exchange_rate?: number;
          id?: string;
          linked_invoice_id?: string | null;
          notes?: string | null;
          reason?: string | null;
          restock?: boolean;
          restocking_fee?: number;
          round_off_amount?: number;
          salesperson_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'credit_notes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_notes_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_notes_linked_invoice_id_fkey';
            columns: ['linked_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_notes_salesperson_id_fkey';
            columns: ['salesperson_id'];
            isOneToOne: false;
            referencedRelation: 'salespeople';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'credit_notes_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      debit_note_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          debit_note_id: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          line_subtotal: number;
          line_total: number;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          restock_warehouse_id: string | null;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_cost: number;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          vendor_bill_item_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          debit_note_id: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          restock_warehouse_id?: string | null;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          vendor_bill_item_id?: string | null;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          debit_note_id?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          restock_warehouse_id?: string | null;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost?: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          vendor_bill_item_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'debit_note_items_debit_note_id_fkey';
            columns: ['debit_note_id'];
            isOneToOne: false;
            referencedRelation: 'debit_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_note_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_note_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_note_items_restock_warehouse_id_fkey';
            columns: ['restock_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_note_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_note_items_vendor_bill_item_id_fkey';
            columns: ['vendor_bill_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_bill_line_returnable';
            referencedColumns: ['vendor_bill_item_id'];
          },
          {
            foreignKeyName: 'debit_note_items_vendor_bill_item_id_fkey';
            columns: ['vendor_bill_item_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bill_items';
            referencedColumns: ['id'];
          },
        ];
      };
      debit_notes: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          debit_note_number: string;
          discount_amount: number;
          exchange_rate: number;
          id: string;
          linked_bill_id: string | null;
          notes: string | null;
          reason: string | null;
          round_off_amount: number;
          status: string;
          subtotal: number;
          supplier_id: string;
          tax_amount: number;
          total_amount: number;
          updated_at: string;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          debit_note_number: string;
          discount_amount?: number;
          exchange_rate?: number;
          id?: string;
          linked_bill_id?: string | null;
          notes?: string | null;
          reason?: string | null;
          round_off_amount?: number;
          status?: string;
          subtotal?: number;
          supplier_id: string;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          debit_note_number?: string;
          discount_amount?: number;
          exchange_rate?: number;
          id?: string;
          linked_bill_id?: string | null;
          notes?: string | null;
          reason?: string | null;
          round_off_amount?: number;
          status?: string;
          subtotal?: number;
          supplier_id?: string;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'debit_notes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_notes_linked_bill_id_fkey';
            columns: ['linked_bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_notes_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'debit_notes_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      deferred_cogs_queue: {
        Row: {
          company_id: string;
          created_at: string;
          flush_unit_cost: number | null;
          flushed_at: string | null;
          flushed_journal_entry_id: string | null;
          id: string;
          invoice_item_id: string;
          product_id: string;
          quantity: number;
          sale_date: string;
          sale_invoice_id: string;
          status: string;
          updated_at: string;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          flush_unit_cost?: number | null;
          flushed_at?: string | null;
          flushed_journal_entry_id?: string | null;
          id?: string;
          invoice_item_id: string;
          product_id: string;
          quantity: number;
          sale_date: string;
          sale_invoice_id: string;
          status?: string;
          updated_at?: string;
          warehouse_id: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          flush_unit_cost?: number | null;
          flushed_at?: string | null;
          flushed_journal_entry_id?: string | null;
          id?: string;
          invoice_item_id?: string;
          product_id?: string;
          quantity?: number;
          sale_date?: string;
          sale_invoice_id?: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'deferred_cogs_queue_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_flushed_journal_entry_id_fkey';
            columns: ['flushed_journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_invoice_line_returnable';
            referencedColumns: ['invoice_item_id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_sale_invoice_id_fkey';
            columns: ['sale_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deferred_cogs_queue_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      delivery_note_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          delivery_note_id: string;
          description: string | null;
          id: string;
          product_id: string;
          product_unit_id: string | null;
          quantity: number;
          sort_order: number;
          unit_factor: number | null;
          unit_label: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          delivery_note_id: string;
          description?: string | null;
          id?: string;
          product_id: string;
          product_unit_id?: string | null;
          quantity: number;
          sort_order?: number;
          unit_factor?: number | null;
          unit_label?: string | null;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          delivery_note_id?: string;
          description?: string | null;
          id?: string;
          product_id?: string;
          product_unit_id?: string | null;
          quantity?: number;
          sort_order?: number;
          unit_factor?: number | null;
          unit_label?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'delivery_note_items_delivery_note_id_fkey';
            columns: ['delivery_note_id'];
            isOneToOne: false;
            referencedRelation: 'delivery_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_note_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_note_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
        ];
      };
      delivery_notes: {
        Row: {
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          date: string;
          delivered_by: string | null;
          delivery_number: string;
          id: string;
          notes: string | null;
          received_by: string | null;
          sales_order_id: string;
          status: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          date: string;
          delivered_by?: string | null;
          delivery_number: string;
          id?: string;
          notes?: string | null;
          received_by?: string | null;
          sales_order_id: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          date?: string;
          delivered_by?: string | null;
          delivery_number?: string;
          id?: string;
          notes?: string | null;
          received_by?: string | null;
          sales_order_id?: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'delivery_notes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_notes_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_notes_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_notes_sales_order_id_fkey';
            columns: ['sales_order_id'];
            isOneToOne: false;
            referencedRelation: 'sales_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_notes_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_notes_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      depreciation_entries: {
        Row: {
          asset_id: string;
          book_value_after: number;
          charge: number;
          company_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          journal_entry_id: string | null;
          period_end: string;
          reversed_at: string | null;
          reversed_je_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          book_value_after: number;
          charge: number;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          period_end: string;
          reversed_at?: string | null;
          reversed_je_id?: string | null;
        };
        Update: {
          asset_id?: string;
          book_value_after?: number;
          charge?: number;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          period_end?: string;
          reversed_at?: string | null;
          reversed_je_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'depreciation_entries_asset_id_fkey';
            columns: ['asset_id'];
            isOneToOne: false;
            referencedRelation: 'fixed_assets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'depreciation_entries_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      document_sequences: {
        Row: {
          company_id: string;
          created_at: string;
          current_value: number;
          format: string;
          last_reset_year: number | null;
          pad_zeros: number;
          prefix: string;
          reset_yearly: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          current_value?: number;
          format?: string;
          last_reset_year?: number | null;
          pad_zeros?: number;
          prefix: string;
          reset_yearly?: boolean;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          current_value?: number;
          format?: string;
          last_reset_year?: number | null;
          pad_zeros?: number;
          prefix?: string;
          reset_yearly?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'document_sequences_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      e_invoice_documents: {
        Row: {
          ack_date: string | null;
          ack_no: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          company_id: string;
          content_hash: string;
          created_at: string;
          credit_note_id: string | null;
          error_message: string | null;
          format: string;
          generated_at: string;
          generated_by: string | null;
          id: string;
          invoice_id: string | null;
          irn: string | null;
          jurisdiction: string;
          last_send_at: string | null;
          payload: string;
          provider: string | null;
          provider_message_id: string | null;
          qr_data: string | null;
          reference_number: string | null;
          send_attempts: number;
          status: string;
          submitted_at: string | null;
          submitted_by: string | null;
          updated_at: string;
          zatca_cleared_xml: string | null;
          zatca_environment: string | null;
          zatca_icv: number | null;
          zatca_invoice_hash: string | null;
          zatca_kind: string | null;
          zatca_pih: string | null;
          zatca_result: Json | null;
          zatca_uuid: string | null;
        };
        ComputedFields: never;
        Insert: {
          ack_date?: string | null;
          ack_no?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          company_id: string;
          content_hash: string;
          created_at?: string;
          credit_note_id?: string | null;
          error_message?: string | null;
          format: string;
          generated_at?: string;
          generated_by?: string | null;
          id?: string;
          invoice_id?: string | null;
          irn?: string | null;
          jurisdiction: string;
          last_send_at?: string | null;
          payload: string;
          provider?: string | null;
          provider_message_id?: string | null;
          qr_data?: string | null;
          reference_number?: string | null;
          send_attempts?: number;
          status?: string;
          submitted_at?: string | null;
          submitted_by?: string | null;
          updated_at?: string;
          zatca_cleared_xml?: string | null;
          zatca_environment?: string | null;
          zatca_icv?: number | null;
          zatca_invoice_hash?: string | null;
          zatca_kind?: string | null;
          zatca_pih?: string | null;
          zatca_result?: Json | null;
          zatca_uuid?: string | null;
        };
        Update: {
          ack_date?: string | null;
          ack_no?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          company_id?: string;
          content_hash?: string;
          created_at?: string;
          credit_note_id?: string | null;
          error_message?: string | null;
          format?: string;
          generated_at?: string;
          generated_by?: string | null;
          id?: string;
          invoice_id?: string | null;
          irn?: string | null;
          jurisdiction?: string;
          last_send_at?: string | null;
          payload?: string;
          provider?: string | null;
          provider_message_id?: string | null;
          qr_data?: string | null;
          reference_number?: string | null;
          send_attempts?: number;
          status?: string;
          submitted_at?: string | null;
          submitted_by?: string | null;
          updated_at?: string;
          zatca_cleared_xml?: string | null;
          zatca_environment?: string | null;
          zatca_icv?: number | null;
          zatca_invoice_hash?: string | null;
          zatca_kind?: string | null;
          zatca_pih?: string | null;
          zatca_result?: Json | null;
          zatca_uuid?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'e_invoice_documents_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'e_invoice_documents_credit_note_id_fkey';
            columns: ['credit_note_id'];
            isOneToOne: false;
            referencedRelation: 'credit_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'e_invoice_documents_invoice_id_fkey';
            columns: ['invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
        ];
      };
      einvoice_inbound_documents: {
        Row: {
          company_id: string;
          content_hash: string | null;
          currency: string | null;
          document_number: string | null;
          due_date: string | null;
          format: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          ignore_reason: string | null;
          issue_date: string | null;
          kind: string;
          parsed: NonNullable<Json>;
          payload: string;
          provider: string;
          provider_message_id: string;
          received_at: string;
          receiver_endpoint: string | null;
          status: string;
          supplier_endpoint: string | null;
          supplier_id: string | null;
          supplier_name: string | null;
          supplier_tax_id: string | null;
          tax_amount: number | null;
          total_amount: number | null;
          updated_at: string;
          vendor_bill_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          content_hash?: string | null;
          currency?: string | null;
          document_number?: string | null;
          due_date?: string | null;
          format?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          ignore_reason?: string | null;
          issue_date?: string | null;
          kind: string;
          parsed?: NonNullable<Json>;
          payload: string;
          provider: string;
          provider_message_id: string;
          received_at?: string;
          receiver_endpoint?: string | null;
          status?: string;
          supplier_endpoint?: string | null;
          supplier_id?: string | null;
          supplier_name?: string | null;
          supplier_tax_id?: string | null;
          tax_amount?: number | null;
          total_amount?: number | null;
          updated_at?: string;
          vendor_bill_id?: string | null;
        };
        Update: {
          company_id?: string;
          content_hash?: string | null;
          currency?: string | null;
          document_number?: string | null;
          due_date?: string | null;
          format?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          ignore_reason?: string | null;
          issue_date?: string | null;
          kind?: string;
          parsed?: NonNullable<Json>;
          payload?: string;
          provider?: string;
          provider_message_id?: string;
          received_at?: string;
          receiver_endpoint?: string | null;
          status?: string;
          supplier_endpoint?: string | null;
          supplier_id?: string | null;
          supplier_name?: string | null;
          supplier_tax_id?: string | null;
          tax_amount?: number | null;
          total_amount?: number | null;
          updated_at?: string;
          vendor_bill_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'einvoice_inbound_documents_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'einvoice_inbound_documents_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'einvoice_inbound_documents_vendor_bill_id_fkey';
            columns: ['vendor_bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
        ];
      };
      einvoice_provider_accounts: {
        Row: {
          company_id: string;
          connected_at: string;
          connected_by: string | null;
          environment: string;
          participant_id: string | null;
          provider: string;
          secret_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          connected_at?: string;
          connected_by?: string | null;
          environment?: string;
          participant_id?: string | null;
          provider: string;
          secret_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          connected_at?: string;
          connected_by?: string | null;
          environment?: string;
          participant_id?: string | null;
          provider?: string;
          secret_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'einvoice_provider_accounts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      einvoice_provider_events: {
        Row: {
          document_id: string | null;
          event_id: string;
          id: string;
          message_id: string | null;
          payload: NonNullable<Json>;
          provider: string;
          received_at: string;
          status: string | null;
        };
        ComputedFields: never;
        Insert: {
          document_id?: string | null;
          event_id: string;
          id?: string;
          message_id?: string | null;
          payload: NonNullable<Json>;
          provider: string;
          received_at?: string;
          status?: string | null;
        };
        Update: {
          document_id?: string | null;
          event_id?: string;
          id?: string;
          message_id?: string | null;
          payload?: NonNullable<Json>;
          provider?: string;
          received_at?: string;
          status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'einvoice_provider_events_document_id_fkey';
            columns: ['document_id'];
            isOneToOne: false;
            referencedRelation: 'e_invoice_documents';
            referencedColumns: ['id'];
          },
        ];
      };
      einvoice_send_attempts: {
        Row: {
          attempted_at: string;
          company_id: string;
          document_id: string;
          error: string | null;
          id: string;
          message_id: string | null;
          outcome: string;
          provider: string;
          response: Json | null;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          company_id: string;
          document_id: string;
          error?: string | null;
          id?: string;
          message_id?: string | null;
          outcome: string;
          provider: string;
          response?: Json | null;
        };
        Update: {
          attempted_at?: string;
          company_id?: string;
          document_id?: string;
          error?: string | null;
          id?: string;
          message_id?: string | null;
          outcome?: string;
          provider?: string;
          response?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: 'einvoice_send_attempts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'einvoice_send_attempts_document_id_fkey';
            columns: ['document_id'];
            isOneToOne: false;
            referencedRelation: 'e_invoice_documents';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_assets: {
        Row: {
          charge_amount: number;
          close_note: string | null;
          closed_by: string | null;
          closed_on: string | null;
          company_id: string;
          created_at: string;
          created_by: string | null;
          employee_id: string;
          fixed_asset_id: string | null;
          from_asset_id: string | null;
          id: string;
          issued_on: string;
          kind: string;
          name: string;
          note: string | null;
          serial_no: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          charge_amount?: number;
          close_note?: string | null;
          closed_by?: string | null;
          closed_on?: string | null;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          employee_id: string;
          fixed_asset_id?: string | null;
          from_asset_id?: string | null;
          id?: string;
          issued_on?: string;
          kind: string;
          name: string;
          note?: string | null;
          serial_no?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          charge_amount?: number;
          close_note?: string | null;
          closed_by?: string | null;
          closed_on?: string | null;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          employee_id?: string;
          fixed_asset_id?: string | null;
          from_asset_id?: string | null;
          id?: string;
          issued_on?: string;
          kind?: string;
          name?: string;
          note?: string | null;
          serial_no?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_assets_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_assets_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_assets_fixed_asset_id_fkey';
            columns: ['fixed_asset_id'];
            isOneToOne: false;
            referencedRelation: 'fixed_assets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_assets_from_asset_id_fkey';
            columns: ['from_asset_id'];
            isOneToOne: false;
            referencedRelation: 'employee_assets';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_documents: {
        Row: {
          company_id: string;
          created_at: string;
          doc_type: string;
          employee_id: string;
          file_name: string;
          file_size: number;
          id: string;
          leave_request_id: string | null;
          mime_type: string;
          storage_path: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          doc_type: string;
          employee_id: string;
          file_name: string;
          file_size: number;
          id?: string;
          leave_request_id?: string | null;
          mime_type: string;
          storage_path: string;
          uploaded_by?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          doc_type?: string;
          employee_id?: string;
          file_name?: string;
          file_size?: number;
          id?: string;
          leave_request_id?: string | null;
          mime_type?: string;
          storage_path?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_documents_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_documents_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_documents_leave_request_id_fkey';
            columns: ['leave_request_id'];
            isOneToOne: false;
            referencedRelation: 'leave_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_events: {
        Row: {
          by_user: string | null;
          company_id: string;
          created_at: string;
          effective_date: string;
          employee_id: string;
          event_type: string;
          id: string;
          new_value: Json | null;
          old_value: Json | null;
        };
        ComputedFields: never;
        Insert: {
          by_user?: string | null;
          company_id: string;
          created_at?: string;
          effective_date?: string;
          employee_id: string;
          event_type: string;
          id?: string;
          new_value?: Json | null;
          old_value?: Json | null;
        };
        Update: {
          by_user?: string | null;
          company_id?: string;
          created_at?: string;
          effective_date?: string;
          employee_id?: string;
          event_type?: string;
          id?: string;
          new_value?: Json | null;
          old_value?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_events_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_events_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_exits: {
        Row: {
          cancel_reason: string | null;
          checklist: NonNullable<Json>;
          company_id: string;
          created_at: string;
          created_by: string | null;
          employee_id: string;
          exit_type: string;
          id: string;
          last_working_day: string;
          notes: string | null;
          notice_date: string;
          settled_at: string | null;
          settlement: Json | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_reason?: string | null;
          checklist?: NonNullable<Json>;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          employee_id: string;
          exit_type: string;
          id?: string;
          last_working_day: string;
          notes?: string | null;
          notice_date: string;
          settled_at?: string | null;
          settlement?: Json | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          cancel_reason?: string | null;
          checklist?: NonNullable<Json>;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          employee_id?: string;
          exit_type?: string;
          id?: string;
          last_working_day?: string;
          notes?: string | null;
          notice_date?: string;
          settled_at?: string | null;
          settlement?: Json | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_exits_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_exits_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_loan_recoveries: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          date: string;
          employee_id: string;
          exit_id: string | null;
          id: string;
          journal_entry_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          company_id: string;
          created_at?: string;
          date: string;
          employee_id: string;
          exit_id?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          date?: string;
          employee_id?: string;
          exit_id?: string | null;
          id?: string;
          journal_entry_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_loan_recoveries_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loan_recoveries_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loan_recoveries_exit_id_fkey';
            columns: ['exit_id'];
            isOneToOne: false;
            referencedRelation: 'employee_exits';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loan_recoveries_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_loans: {
        Row: {
          amount: number;
          balance: number;
          bank_account_id: string | null;
          company_id: string;
          created_at: string;
          date: string;
          employee_id: string;
          id: string;
          journal_entry_id: string | null;
          kind: string;
          monthly_installment: number;
          notes: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          balance: number;
          bank_account_id?: string | null;
          company_id: string;
          created_at?: string;
          date: string;
          employee_id: string;
          id?: string;
          journal_entry_id?: string | null;
          kind?: string;
          monthly_installment?: number;
          notes?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          balance?: number;
          bank_account_id?: string | null;
          company_id?: string;
          created_at?: string;
          date?: string;
          employee_id?: string;
          id?: string;
          journal_entry_id?: string | null;
          kind?: string;
          monthly_installment?: number;
          notes?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_loans_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loans_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loans_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_loans_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      employee_salary: {
        Row: {
          basic_salary: number;
          by_user: string | null;
          company_id: string;
          components: NonNullable<Json>;
          created_at: string;
          effective_from: string;
          employee_id: string;
          housing_allowance: number;
          id: string;
          note: string | null;
          other_allowance: number;
          transport_allowance: number;
        };
        ComputedFields: never;
        Insert: {
          basic_salary?: number;
          by_user?: string | null;
          company_id: string;
          components?: NonNullable<Json>;
          created_at?: string;
          effective_from: string;
          employee_id: string;
          housing_allowance?: number;
          id?: string;
          note?: string | null;
          other_allowance?: number;
          transport_allowance?: number;
        };
        Update: {
          basic_salary?: number;
          by_user?: string | null;
          company_id?: string;
          components?: NonNullable<Json>;
          created_at?: string;
          effective_from?: string;
          employee_id?: string;
          housing_allowance?: number;
          id?: string;
          note?: string | null;
          other_allowance?: number;
          transport_allowance?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'employee_salary_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employee_salary_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      employees: {
        Row: {
          address: string | null;
          bank_name: string | null;
          bank_routing_code: string | null;
          basic_salary: number;
          branch_id: string | null;
          code: string | null;
          company_id: string;
          confirmation_date: string | null;
          contract_end: string | null;
          contract_start: string | null;
          created_at: string;
          date_of_birth: string | null;
          department: string | null;
          designation: string | null;
          email: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emirates_id: string | null;
          emirates_id_expiry: string | null;
          employment_type: string | null;
          gender: string | null;
          housing_allowance: number;
          iban: string | null;
          id: string;
          include_in_payroll: boolean;
          is_active: boolean;
          is_purchaser: boolean;
          joining_date: string | null;
          labour_card_expiry: string | null;
          labour_card_no: string | null;
          leaving_reason: string | null;
          marital_status: string | null;
          mol_id: string | null;
          name: string;
          name_ar: string | null;
          nationality: string | null;
          notes: string | null;
          other_allowance: number;
          passport_expiry: string | null;
          passport_no: string | null;
          pay_method: string | null;
          phone: string | null;
          photo_path: string | null;
          probation_end: string | null;
          reports_to_id: string | null;
          social_schemes: string[];
          transport_allowance: number;
          updated_at: string;
          user_id: string | null;
          visa_expiry: string | null;
          visa_no: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          bank_name?: string | null;
          bank_routing_code?: string | null;
          basic_salary?: number;
          branch_id?: string | null;
          code?: string | null;
          company_id: string;
          confirmation_date?: string | null;
          contract_end?: string | null;
          contract_start?: string | null;
          created_at?: string;
          date_of_birth?: string | null;
          department?: string | null;
          designation?: string | null;
          email?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emirates_id?: string | null;
          emirates_id_expiry?: string | null;
          employment_type?: string | null;
          gender?: string | null;
          housing_allowance?: number;
          iban?: string | null;
          id?: string;
          include_in_payroll?: boolean;
          is_active?: boolean;
          is_purchaser?: boolean;
          joining_date?: string | null;
          labour_card_expiry?: string | null;
          labour_card_no?: string | null;
          leaving_reason?: string | null;
          marital_status?: string | null;
          mol_id?: string | null;
          name: string;
          name_ar?: string | null;
          nationality?: string | null;
          notes?: string | null;
          other_allowance?: number;
          passport_expiry?: string | null;
          passport_no?: string | null;
          pay_method?: string | null;
          phone?: string | null;
          photo_path?: string | null;
          probation_end?: string | null;
          reports_to_id?: string | null;
          social_schemes?: string[];
          transport_allowance?: number;
          updated_at?: string;
          user_id?: string | null;
          visa_expiry?: string | null;
          visa_no?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          address?: string | null;
          bank_name?: string | null;
          bank_routing_code?: string | null;
          basic_salary?: number;
          branch_id?: string | null;
          code?: string | null;
          company_id?: string;
          confirmation_date?: string | null;
          contract_end?: string | null;
          contract_start?: string | null;
          created_at?: string;
          date_of_birth?: string | null;
          department?: string | null;
          designation?: string | null;
          email?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          emirates_id?: string | null;
          emirates_id_expiry?: string | null;
          employment_type?: string | null;
          gender?: string | null;
          housing_allowance?: number;
          iban?: string | null;
          id?: string;
          include_in_payroll?: boolean;
          is_active?: boolean;
          is_purchaser?: boolean;
          joining_date?: string | null;
          labour_card_expiry?: string | null;
          labour_card_no?: string | null;
          leaving_reason?: string | null;
          marital_status?: string | null;
          mol_id?: string | null;
          name?: string;
          name_ar?: string | null;
          nationality?: string | null;
          notes?: string | null;
          other_allowance?: number;
          passport_expiry?: string | null;
          passport_no?: string | null;
          pay_method?: string | null;
          phone?: string | null;
          photo_path?: string | null;
          probation_end?: string | null;
          reports_to_id?: string | null;
          social_schemes?: string[];
          transport_allowance?: number;
          updated_at?: string;
          user_id?: string | null;
          visa_expiry?: string | null;
          visa_no?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'employees_branch_id_fkey';
            columns: ['branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employees_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employees_reports_to_id_fkey';
            columns: ['reports_to_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employees_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'employees_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      eway_bills: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          distance_km: number;
          ewb_date: string | null;
          ewb_number: string | null;
          id: string;
          invoice_id: string;
          payload: Json | null;
          status: string;
          trans_doc_date: string | null;
          trans_doc_no: string | null;
          trans_mode: number;
          transporter_id: string | null;
          transporter_name: string | null;
          updated_at: string;
          valid_until: string | null;
          vehicle_no: string | null;
          vehicle_type: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          distance_km?: number;
          ewb_date?: string | null;
          ewb_number?: string | null;
          id?: string;
          invoice_id: string;
          payload?: Json | null;
          status?: string;
          trans_doc_date?: string | null;
          trans_doc_no?: string | null;
          trans_mode?: number;
          transporter_id?: string | null;
          transporter_name?: string | null;
          updated_at?: string;
          valid_until?: string | null;
          vehicle_no?: string | null;
          vehicle_type?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          distance_km?: number;
          ewb_date?: string | null;
          ewb_number?: string | null;
          id?: string;
          invoice_id?: string;
          payload?: Json | null;
          status?: string;
          trans_doc_date?: string | null;
          trans_doc_no?: string | null;
          trans_mode?: number;
          transporter_id?: string | null;
          transporter_name?: string | null;
          updated_at?: string;
          valid_until?: string | null;
          vehicle_no?: string | null;
          vehicle_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'eway_bills_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'eway_bills_invoice_id_fkey';
            columns: ['invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
        ];
      };
      exchange_rates: {
        Row: {
          company_id: string;
          created_at: string;
          effective_date: string;
          exchange_rate: number;
          from_currency: string;
          id: string;
          to_currency: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          effective_date?: string;
          exchange_rate: number;
          from_currency: string;
          id?: string;
          to_currency: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          effective_date?: string;
          exchange_rate?: number;
          from_currency?: string;
          id?: string;
          to_currency?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'exchange_rates_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      expense_items: {
        Row: {
          billed_invoice_id: string | null;
          billed_invoice_item_id: string | null;
          created_at: string;
          customer_id: string | null;
          description: string | null;
          expense_account_id: string;
          expense_id: string;
          id: string;
          is_billable: boolean;
          line_subtotal: number;
          line_total: number;
          quantity: number;
          sort_order: number;
          tax_amount: number;
          tax_rate: number;
          unit_amount: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          billed_invoice_id?: string | null;
          billed_invoice_item_id?: string | null;
          created_at?: string;
          customer_id?: string | null;
          description?: string | null;
          expense_account_id: string;
          expense_id: string;
          id?: string;
          is_billable?: boolean;
          line_subtotal?: number;
          line_total?: number;
          quantity?: number;
          sort_order?: number;
          tax_amount?: number;
          tax_rate?: number;
          unit_amount?: number;
          updated_at?: string;
        };
        Update: {
          billed_invoice_id?: string | null;
          billed_invoice_item_id?: string | null;
          created_at?: string;
          customer_id?: string | null;
          description?: string | null;
          expense_account_id?: string;
          expense_id?: string;
          id?: string;
          is_billable?: boolean;
          line_subtotal?: number;
          line_total?: number;
          quantity?: number;
          sort_order?: number;
          tax_amount?: number;
          tax_rate?: number;
          unit_amount?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expense_items_billed_invoice_id_fkey';
            columns: ['billed_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expense_items_billed_invoice_item_id_fkey';
            columns: ['billed_invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expense_items_billed_invoice_item_id_fkey';
            columns: ['billed_invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_invoice_line_returnable';
            referencedColumns: ['invoice_item_id'];
          },
          {
            foreignKeyName: 'expense_items_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expense_items_expense_account_id_fkey';
            columns: ['expense_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expense_items_expense_id_fkey';
            columns: ['expense_id'];
            isOneToOne: false;
            referencedRelation: 'expenses';
            referencedColumns: ['id'];
          },
        ];
      };
      expenses: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          created_by: string | null;
          date: string;
          description: string;
          expense_account_id: string;
          expense_number: string;
          id: string;
          paid_from_account_id: string;
          project_id: string | null;
          receipt_url: string | null;
          reference: string | null;
          related_contact_id: string | null;
          status: string;
          supplier_id: string | null;
          tax_amount: number;
          total_amount: number;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          date: string;
          description: string;
          expense_account_id: string;
          expense_number: string;
          id?: string;
          paid_from_account_id: string;
          project_id?: string | null;
          receipt_url?: string | null;
          reference?: string | null;
          related_contact_id?: string | null;
          status?: string;
          supplier_id?: string | null;
          tax_amount?: number;
          total_amount: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          date?: string;
          description?: string;
          expense_account_id?: string;
          expense_number?: string;
          id?: string;
          paid_from_account_id?: string;
          project_id?: string | null;
          receipt_url?: string | null;
          reference?: string | null;
          related_contact_id?: string | null;
          status?: string;
          supplier_id?: string | null;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'expenses_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_expense_account_id_fkey';
            columns: ['expense_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_paid_from_account_id_fkey';
            columns: ['paid_from_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_related_contact_id_fkey';
            columns: ['related_contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expenses_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      fiscal_year_closes: {
        Row: {
          closed_at: string | null;
          closed_by: string | null;
          company_id: string;
          created_at: string;
          created_by: string | null;
          fiscal_year: number;
          fiscal_year_end: string;
          fiscal_year_start: string;
          id: string;
          je_id: string | null;
          net_income: number;
          prior_lock_date: string | null;
          reopened_at: string | null;
          reopened_by: string | null;
          retained_earnings_code: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string | null;
          closed_by?: string | null;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          fiscal_year: number;
          fiscal_year_end: string;
          fiscal_year_start: string;
          id?: string;
          je_id?: string | null;
          net_income?: number;
          prior_lock_date?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          retained_earnings_code?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          closed_at?: string | null;
          closed_by?: string | null;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          fiscal_year?: number;
          fiscal_year_end?: string;
          fiscal_year_start?: string;
          id?: string;
          je_id?: string | null;
          net_income?: number;
          prior_lock_date?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          retained_earnings_code?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fiscal_year_closes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fiscal_year_closes_je_id_fkey';
            columns: ['je_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      fixed_asset_purchases: {
        Row: {
          asset_specs: NonNullable<Json>;
          company_id: string;
          created_at: string;
          created_by: string | null;
          doc_id: string;
          doc_type: string;
          id: string;
          notes: string | null;
          payment_type: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          asset_specs?: NonNullable<Json>;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          doc_id: string;
          doc_type: string;
          id?: string;
          notes?: string | null;
          payment_type: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          asset_specs?: NonNullable<Json>;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          doc_id?: string;
          doc_type?: string;
          id?: string;
          notes?: string | null;
          payment_type?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'fixed_asset_purchases_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      fixed_assets: {
        Row: {
          accum_dep_account_code: string;
          accumulated_depreciation: number;
          acquisition_date: string;
          asset_account_code: string;
          asset_tag: string | null;
          category: string | null;
          company_id: string;
          cost: number;
          created_at: string;
          created_by: string | null;
          disposal_date: string | null;
          disposal_gain_loss: number | null;
          disposal_je_id: string | null;
          disposal_proceeds: number | null;
          expense_account_code: string;
          id: string;
          in_service_date: string;
          last_depreciated_period: string | null;
          method: string;
          name: string;
          notes: string | null;
          parent_asset_id: string | null;
          purchase_id: string | null;
          quantity: number;
          salvage_value: number;
          status: string;
          updated_at: string;
          useful_life_months: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          wdv_rate: number;
        };
        ComputedFields: never;
        Insert: {
          accum_dep_account_code?: string;
          accumulated_depreciation?: number;
          acquisition_date: string;
          asset_account_code: string;
          asset_tag?: string | null;
          category?: string | null;
          company_id: string;
          cost: number;
          created_at?: string;
          created_by?: string | null;
          disposal_date?: string | null;
          disposal_gain_loss?: number | null;
          disposal_je_id?: string | null;
          disposal_proceeds?: number | null;
          expense_account_code?: string;
          id?: string;
          in_service_date: string;
          last_depreciated_period?: string | null;
          method?: string;
          name: string;
          notes?: string | null;
          parent_asset_id?: string | null;
          purchase_id?: string | null;
          quantity?: number;
          salvage_value?: number;
          status?: string;
          updated_at?: string;
          useful_life_months?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          wdv_rate?: number;
        };
        Update: {
          accum_dep_account_code?: string;
          accumulated_depreciation?: number;
          acquisition_date?: string;
          asset_account_code?: string;
          asset_tag?: string | null;
          category?: string | null;
          company_id?: string;
          cost?: number;
          created_at?: string;
          created_by?: string | null;
          disposal_date?: string | null;
          disposal_gain_loss?: number | null;
          disposal_je_id?: string | null;
          disposal_proceeds?: number | null;
          expense_account_code?: string;
          id?: string;
          in_service_date?: string;
          last_depreciated_period?: string | null;
          method?: string;
          name?: string;
          notes?: string | null;
          parent_asset_id?: string | null;
          purchase_id?: string | null;
          quantity?: number;
          salvage_value?: number;
          status?: string;
          updated_at?: string;
          useful_life_months?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          wdv_rate?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'fixed_assets_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fixed_assets_parent_asset_id_fkey';
            columns: ['parent_asset_id'];
            isOneToOne: false;
            referencedRelation: 'fixed_assets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fixed_assets_purchase_id_fkey';
            columns: ['purchase_id'];
            isOneToOne: false;
            referencedRelation: 'fixed_asset_purchases';
            referencedColumns: ['id'];
          },
        ];
      };
      general_ledger: {
        Row: {
          account_code: string;
          account_id: string;
          company_id: string;
          contact_id: string | null;
          created_at: string;
          credit: number;
          date: string;
          debit: number;
          description: string | null;
          id: string;
          journal_entry_id: string;
          project_id: string | null;
          reconciliation_id: string | null;
          related_doc_id: string | null;
          related_doc_type: string | null;
          reversal_of_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_code: string;
          account_id: string;
          company_id: string;
          contact_id?: string | null;
          created_at?: string;
          credit?: number;
          date: string;
          debit?: number;
          description?: string | null;
          id?: string;
          journal_entry_id: string;
          project_id?: string | null;
          reconciliation_id?: string | null;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
        };
        Update: {
          account_code?: string;
          account_id?: string;
          company_id?: string;
          contact_id?: string | null;
          created_at?: string;
          credit?: number;
          date?: string;
          debit?: number;
          description?: string | null;
          id?: string;
          journal_entry_id?: string;
          project_id?: string | null;
          reconciliation_id?: string | null;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'general_ledger_account_id_fkey';
            columns: ['account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reconciliation_id_fkey';
            columns: ['reconciliation_id'];
            isOneToOne: false;
            referencedRelation: 'bank_reconciliations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'general_ledger';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'gl_active';
            referencedColumns: ['id'];
          },
        ];
      };
      geographic_areas: {
        Row: {
          area_name: string;
          company_id: string | null;
          created_at: string;
          id: string;
          is_active: boolean;
          is_system: boolean;
          region_id: string;
        };
        ComputedFields: never;
        Insert: {
          area_name: string;
          company_id?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          region_id: string;
        };
        Update: {
          area_name?: string;
          company_id?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          region_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'geographic_areas_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'geographic_areas_region_id_fkey';
            columns: ['region_id'];
            isOneToOne: false;
            referencedRelation: 'geographic_regions';
            referencedColumns: ['id'];
          },
        ];
      };
      geographic_regions: {
        Row: {
          company_id: string | null;
          country_code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_system: boolean;
          region_name: string;
          region_type: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          country_code: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          region_name: string;
          region_type?: string;
        };
        Update: {
          company_id?: string | null;
          country_code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          region_name?: string;
          region_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'geographic_regions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      goods_receipt_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          grn_id: string;
          id: string;
          notes: string | null;
          product_id: string;
          product_unit_id: string | null;
          qty_received: number;
          serial_numbers: string[] | null;
          total_cost: number;
          unit_cost: number;
          unit_factor: number | null;
          unit_label: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          grn_id: string;
          id?: string;
          notes?: string | null;
          product_id: string;
          product_unit_id?: string | null;
          qty_received: number;
          serial_numbers?: string[] | null;
          total_cost?: number;
          unit_cost: number;
          unit_factor?: number | null;
          unit_label?: string | null;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          grn_id?: string;
          id?: string;
          notes?: string | null;
          product_id?: string;
          product_unit_id?: string | null;
          qty_received?: number;
          serial_numbers?: string[] | null;
          total_cost?: number;
          unit_cost?: number;
          unit_factor?: number | null;
          unit_label?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'goods_receipt_items_grn_id_fkey';
            columns: ['grn_id'];
            isOneToOne: false;
            referencedRelation: 'goods_receipts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipt_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipt_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
        ];
      };
      goods_receipts: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          date: string;
          grn_number: string;
          id: string;
          notes: string | null;
          purchase_order_id: string | null;
          status: string;
          supplier_id: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          date: string;
          grn_number: string;
          id?: string;
          notes?: string | null;
          purchase_order_id?: string | null;
          status?: string;
          supplier_id: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          date?: string;
          grn_number?: string;
          id?: string;
          notes?: string | null;
          purchase_order_id?: string | null;
          status?: string;
          supplier_id?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'goods_receipts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipts_purchase_order_id_fkey';
            columns: ['purchase_order_id'];
            isOneToOne: false;
            referencedRelation: 'purchase_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipts_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipts_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goods_receipts_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      holidays: {
        Row: {
          branch_id: string | null;
          company_id: string;
          created_at: string;
          date: string;
          id: string;
          name: string;
          name_ar: string | null;
        };
        ComputedFields: never;
        Insert: {
          branch_id?: string | null;
          company_id: string;
          created_at?: string;
          date: string;
          id?: string;
          name: string;
          name_ar?: string | null;
        };
        Update: {
          branch_id?: string | null;
          company_id?: string;
          created_at?: string;
          date?: string;
          id?: string;
          name?: string;
          name_ar?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'holidays_branch_id_fkey';
            columns: ['branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'holidays_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      hr_settings: {
        Row: {
          approval_chain: string[];
          company_id: string;
          escalate_after_days: number;
          gratuity_params: Json | null;
          gratuity_rule: string | null;
          leave_year_start_month: number;
          overtime_params: Json | null;
          pay_day_basis: string;
          unpaid_base: string;
          updated_at: string;
          weekend_days: number[];
        };
        ComputedFields: never;
        Insert: {
          approval_chain?: string[];
          company_id: string;
          escalate_after_days?: number;
          gratuity_params?: Json | null;
          gratuity_rule?: string | null;
          leave_year_start_month?: number;
          overtime_params?: Json | null;
          pay_day_basis?: string;
          unpaid_base?: string;
          updated_at?: string;
          weekend_days?: number[];
        };
        Update: {
          approval_chain?: string[];
          company_id?: string;
          escalate_after_days?: number;
          gratuity_params?: Json | null;
          gratuity_rule?: string | null;
          leave_year_start_month?: number;
          overtime_params?: Json | null;
          pay_day_basis?: string;
          unpaid_base?: string;
          updated_at?: string;
          weekend_days?: number[];
        };
        Relationships: [
          {
            foreignKeyName: 'hr_settings_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      inventory_adjustment_items: {
        Row: {
          actual_qty: number;
          adjustment_id: string;
          created_at: string;
          difference: number;
          id: string;
          notes: string | null;
          product_id: string;
          system_qty: number;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Insert: {
          actual_qty: number;
          adjustment_id: string;
          created_at?: string;
          difference: number;
          id?: string;
          notes?: string | null;
          product_id: string;
          system_qty: number;
          unit_cost?: number | null;
        };
        Update: {
          actual_qty?: number;
          adjustment_id?: string;
          created_at?: string;
          difference?: number;
          id?: string;
          notes?: string | null;
          product_id?: string;
          system_qty?: number;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'inventory_adjustment_items_adjustment_id_fkey';
            columns: ['adjustment_id'];
            isOneToOne: false;
            referencedRelation: 'inventory_adjustments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'inventory_adjustment_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      inventory_adjustments: {
        Row: {
          adjustment_number: string;
          company_id: string;
          created_at: string;
          date: string;
          id: string;
          notes: string | null;
          reason: string;
          status: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          adjustment_number: string;
          company_id: string;
          created_at?: string;
          date: string;
          id?: string;
          notes?: string | null;
          reason: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id: string;
        };
        Update: {
          adjustment_number?: string;
          company_id?: string;
          created_at?: string;
          date?: string;
          id?: string;
          notes?: string | null;
          reason?: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'inventory_adjustments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'inventory_adjustments_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'inventory_adjustments_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      inventory_settings: {
        Row: {
          barcodes_enabled: boolean;
          brands_enabled: boolean;
          company_id: string;
          created_at: string;
          hidden_product_fields: string[];
          packs_enabled: boolean;
          part_rules_enabled: boolean | null;
          reorder_enabled: boolean;
          repack_enabled: boolean;
          shelf_enabled: boolean;
          transfers_enabled: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          barcodes_enabled?: boolean;
          brands_enabled?: boolean;
          company_id: string;
          created_at?: string;
          hidden_product_fields?: string[];
          packs_enabled?: boolean;
          part_rules_enabled?: boolean | null;
          reorder_enabled?: boolean;
          repack_enabled?: boolean;
          shelf_enabled?: boolean;
          transfers_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          barcodes_enabled?: boolean;
          brands_enabled?: boolean;
          company_id?: string;
          created_at?: string;
          hidden_product_fields?: string[];
          packs_enabled?: boolean;
          part_rules_enabled?: boolean | null;
          reorder_enabled?: boolean;
          repack_enabled?: boolean;
          shelf_enabled?: boolean;
          transfers_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'inventory_settings_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      invoice_items: {
        Row: {
          base_quantity: number | null;
          cost_at_sale: number | null;
          cost_total: number | null;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          exemption_reason_code: string | null;
          id: string;
          invoice_id: string;
          line_subtotal: number;
          line_total: number;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          serial_id: string | null;
          sort_order: number;
          source_expense_item_id: string | null;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          tax_treatment: string;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          cost_at_sale?: number | null;
          cost_total?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          exemption_reason_code?: string | null;
          id?: string;
          invoice_id: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          serial_id?: string | null;
          sort_order?: number;
          source_expense_item_id?: string | null;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          tax_treatment?: string;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price: number;
        };
        Update: {
          base_quantity?: number | null;
          cost_at_sale?: number | null;
          cost_total?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          exemption_reason_code?: string | null;
          id?: string;
          invoice_id?: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          serial_id?: string | null;
          sort_order?: number;
          source_expense_item_id?: string | null;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          tax_treatment?: string;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'invoice_items_invoice_id_fkey';
            columns: ['invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_serial_id_fkey';
            columns: ['serial_id'];
            isOneToOne: false;
            referencedRelation: 'product_serials';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_source_expense_item_id_fkey';
            columns: ['source_expense_item_id'];
            isOneToOne: false;
            referencedRelation: 'expense_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      invoices: {
        Row: {
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          discount_amount: number;
          due_date: string | null;
          exchange_rate: number;
          id: string;
          invoice_number: string;
          is_export: boolean;
          is_opening: boolean;
          notes: string | null;
          place_of_supply_code: string | null;
          pos_session_id: string | null;
          price_level_id: string | null;
          prices_inclusive: boolean;
          project_id: string | null;
          reference: string | null;
          round_off_amount: number;
          sale_channel: string;
          salesperson_id: string | null;
          source_order_id: string | null;
          source_quote_id: string | null;
          status: string;
          subtotal: number;
          tax_amount: number;
          terms: string | null;
          terms_ar: string | null;
          total_amount: number;
          transaction_flags: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          discount_amount?: number;
          due_date?: string | null;
          exchange_rate?: number;
          id?: string;
          invoice_number: string;
          is_export?: boolean;
          is_opening?: boolean;
          notes?: string | null;
          place_of_supply_code?: string | null;
          pos_session_id?: string | null;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          sale_channel?: string;
          salesperson_id?: string | null;
          source_order_id?: string | null;
          source_quote_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          transaction_flags?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          discount_amount?: number;
          due_date?: string | null;
          exchange_rate?: number;
          id?: string;
          invoice_number?: string;
          is_export?: boolean;
          is_opening?: boolean;
          notes?: string | null;
          place_of_supply_code?: string | null;
          pos_session_id?: string | null;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          sale_channel?: string;
          salesperson_id?: string | null;
          source_order_id?: string | null;
          source_quote_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          transaction_flags?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'invoices_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_pos_session_id_fkey';
            columns: ['pos_session_id'];
            isOneToOne: false;
            referencedRelation: 'pos_sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_price_level_id_fkey';
            columns: ['price_level_id'];
            isOneToOne: false;
            referencedRelation: 'price_levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_salesperson_id_fkey';
            columns: ['salesperson_id'];
            isOneToOne: false;
            referencedRelation: 'salespeople';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_source_order_id_fkey';
            columns: ['source_order_id'];
            isOneToOne: false;
            referencedRelation: 'sales_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_source_quote_id_fkey';
            columns: ['source_quote_id'];
            isOneToOne: false;
            referencedRelation: 'sales_quotes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoices_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      journal_entries: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          currency: string | null;
          date: string;
          description: string;
          entry_number: string;
          exchange_rate: number;
          id: string;
          reversal_of_id: string | null;
          reversed_by_id: string | null;
          source_id: string | null;
          source_type: string;
          total_credit: number;
          total_debit: number;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          date: string;
          description: string;
          entry_number: string;
          exchange_rate?: number;
          id?: string;
          reversal_of_id?: string | null;
          reversed_by_id?: string | null;
          source_id?: string | null;
          source_type: string;
          total_credit: number;
          total_debit: number;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          date?: string;
          description?: string;
          entry_number?: string;
          exchange_rate?: number;
          id?: string;
          reversal_of_id?: string | null;
          reversed_by_id?: string | null;
          source_id?: string | null;
          source_type?: string;
          total_credit?: number;
          total_debit?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'journal_entries_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'journal_entries_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'journal_entries_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'journal_entries_reversed_by_id_fkey';
            columns: ['reversed_by_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_ledger: {
        Row: {
          by_user: string | null;
          company_id: string;
          created_at: string;
          days: number;
          employee_id: string;
          entry_date: string;
          id: string;
          kind: string;
          leave_type_id: string;
          note: string | null;
          period: string | null;
          request_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          by_user?: string | null;
          company_id: string;
          created_at?: string;
          days: number;
          employee_id: string;
          entry_date: string;
          id?: string;
          kind: string;
          leave_type_id: string;
          note?: string | null;
          period?: string | null;
          request_id?: string | null;
        };
        Update: {
          by_user?: string | null;
          company_id?: string;
          created_at?: string;
          days?: number;
          employee_id?: string;
          entry_date?: string;
          id?: string;
          kind?: string;
          leave_type_id?: string;
          note?: string | null;
          period?: string | null;
          request_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_ledger_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_ledger_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_ledger_leave_type_id_fkey';
            columns: ['leave_type_id'];
            isOneToOne: false;
            referencedRelation: 'leave_types';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_ledger_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'leave_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_policies: {
        Row: {
          accrual: string;
          allow_negative: boolean;
          branch_id: string | null;
          carry_forward_expiry_months: number | null;
          carry_forward_max: number | null;
          company_id: string;
          count_holidays: boolean;
          count_weekends: boolean;
          country_code: string | null;
          created_at: string;
          department: string | null;
          document_after_days: number | null;
          employment_type: string | null;
          entitlement_days: number;
          id: string;
          is_active: boolean;
          leave_type_id: string;
          max_balance: number | null;
          min_service_months: number;
          name: string;
          needs_verification: boolean;
          negative_limit: number;
          pay_bands: Json | null;
          probation_allowed: boolean;
          service_bands: Json | null;
          source_note: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accrual?: string;
          allow_negative?: boolean;
          branch_id?: string | null;
          carry_forward_expiry_months?: number | null;
          carry_forward_max?: number | null;
          company_id: string;
          count_holidays?: boolean;
          count_weekends?: boolean;
          country_code?: string | null;
          created_at?: string;
          department?: string | null;
          document_after_days?: number | null;
          employment_type?: string | null;
          entitlement_days?: number;
          id?: string;
          is_active?: boolean;
          leave_type_id: string;
          max_balance?: number | null;
          min_service_months?: number;
          name: string;
          needs_verification?: boolean;
          negative_limit?: number;
          pay_bands?: Json | null;
          probation_allowed?: boolean;
          service_bands?: Json | null;
          source_note?: string | null;
          updated_at?: string;
        };
        Update: {
          accrual?: string;
          allow_negative?: boolean;
          branch_id?: string | null;
          carry_forward_expiry_months?: number | null;
          carry_forward_max?: number | null;
          company_id?: string;
          count_holidays?: boolean;
          count_weekends?: boolean;
          country_code?: string | null;
          created_at?: string;
          department?: string | null;
          document_after_days?: number | null;
          employment_type?: string | null;
          entitlement_days?: number;
          id?: string;
          is_active?: boolean;
          leave_type_id?: string;
          max_balance?: number | null;
          min_service_months?: number;
          name?: string;
          needs_verification?: boolean;
          negative_limit?: number;
          pay_bands?: Json | null;
          probation_allowed?: boolean;
          service_bands?: Json | null;
          source_note?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_policies_branch_id_fkey';
            columns: ['branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_policies_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_policies_leave_type_id_fkey';
            columns: ['leave_type_id'];
            isOneToOne: false;
            referencedRelation: 'leave_types';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_request_steps: {
        Row: {
          action: string;
          by_employee: string | null;
          by_user: string | null;
          company_id: string;
          created_at: string;
          id: string;
          kind: string | null;
          note: string | null;
          request_id: string;
          step_no: number;
          to_employee: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          by_employee?: string | null;
          by_user?: string | null;
          company_id: string;
          created_at?: string;
          id?: string;
          kind?: string | null;
          note?: string | null;
          request_id: string;
          step_no: number;
          to_employee?: string | null;
        };
        Update: {
          action?: string;
          by_employee?: string | null;
          by_user?: string | null;
          company_id?: string;
          created_at?: string;
          id?: string;
          kind?: string | null;
          note?: string | null;
          request_id?: string;
          step_no?: number;
          to_employee?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_request_steps_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_request_steps_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'leave_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_requests: {
        Row: {
          chain: NonNullable<Json>;
          company_id: string;
          created_at: string;
          current_step: number;
          date_from: string;
          date_to: string;
          days: number;
          decided_at: string | null;
          employee_id: string;
          half_day: string;
          id: string;
          leave_type_id: string;
          policy_id: string | null;
          reason: string | null;
          status: string;
          submitted_by: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          chain: NonNullable<Json>;
          company_id: string;
          created_at?: string;
          current_step?: number;
          date_from: string;
          date_to: string;
          days: number;
          decided_at?: string | null;
          employee_id: string;
          half_day?: string;
          id?: string;
          leave_type_id: string;
          policy_id?: string | null;
          reason?: string | null;
          status?: string;
          submitted_by?: string | null;
          updated_at?: string;
        };
        Update: {
          chain?: NonNullable<Json>;
          company_id?: string;
          created_at?: string;
          current_step?: number;
          date_from?: string;
          date_to?: string;
          days?: number;
          decided_at?: string | null;
          employee_id?: string;
          half_day?: string;
          id?: string;
          leave_type_id?: string;
          policy_id?: string | null;
          reason?: string | null;
          status?: string;
          submitted_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_requests_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_requests_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_requests_leave_type_id_fkey';
            columns: ['leave_type_id'];
            isOneToOne: false;
            referencedRelation: 'leave_types';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_requests_policy_id_fkey';
            columns: ['policy_id'];
            isOneToOne: false;
            referencedRelation: 'leave_policies';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_salary_payments: {
        Row: {
          amount: number;
          bank_account_id: string | null;
          company_id: string;
          created_at: string;
          date: string;
          days: number;
          employee_id: string;
          id: string;
          journal_entry_id: string | null;
          leave_from: string | null;
          leave_request_id: string | null;
          leave_to: string | null;
          notes: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_account_id?: string | null;
          company_id: string;
          created_at?: string;
          date: string;
          days?: number;
          employee_id: string;
          id?: string;
          journal_entry_id?: string | null;
          leave_from?: string | null;
          leave_request_id?: string | null;
          leave_to?: string | null;
          notes?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          bank_account_id?: string | null;
          company_id?: string;
          created_at?: string;
          date?: string;
          days?: number;
          employee_id?: string;
          id?: string;
          journal_entry_id?: string | null;
          leave_from?: string | null;
          leave_request_id?: string | null;
          leave_to?: string | null;
          notes?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_salary_payments_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_salary_payments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_salary_payments_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_salary_payments_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'leave_salary_payments_leave_request_id_fkey';
            columns: ['leave_request_id'];
            isOneToOne: false;
            referencedRelation: 'leave_requests';
            referencedColumns: ['id'];
          },
        ];
      };
      leave_types: {
        Row: {
          allow_half_day: boolean;
          code: string;
          color: string | null;
          company_id: string;
          created_at: string;
          gender_only: string | null;
          id: string;
          is_active: boolean;
          max_days_per_request: number | null;
          name: string;
          name_ar: string | null;
          needs_balance: boolean;
          pay_kind: string;
          requires_document: boolean;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          allow_half_day?: boolean;
          code: string;
          color?: string | null;
          company_id: string;
          created_at?: string;
          gender_only?: string | null;
          id?: string;
          is_active?: boolean;
          max_days_per_request?: number | null;
          name: string;
          name_ar?: string | null;
          needs_balance?: boolean;
          pay_kind?: string;
          requires_document?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          allow_half_day?: boolean;
          code?: string;
          color?: string | null;
          company_id?: string;
          created_at?: string;
          gender_only?: string | null;
          id?: string;
          is_active?: boolean;
          max_days_per_request?: number | null;
          name?: string;
          name_ar?: string | null;
          needs_balance?: boolean;
          pay_kind?: string;
          requires_document?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'leave_types_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      legal_documents: {
        Row: {
          change_summary_ar: string | null;
          change_summary_en: string | null;
          created_at: string;
          doc_type: string;
          effective_at: string;
          id: string;
          published: boolean;
          requires_acceptance: boolean;
          sha256: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          change_summary_ar?: string | null;
          change_summary_en?: string | null;
          created_at?: string;
          doc_type: string;
          effective_at: string;
          id?: string;
          published?: boolean;
          requires_acceptance?: boolean;
          sha256: string;
          version: string;
        };
        Update: {
          change_summary_ar?: string | null;
          change_summary_en?: string | null;
          created_at?: string;
          doc_type?: string;
          effective_at?: string;
          id?: string;
          published?: boolean;
          requires_acceptance?: boolean;
          sha256?: string;
          version?: string;
        };
        Relationships: [];
      };
      legal_events: {
        Row: {
          app_version: string | null;
          created_at: string;
          doc_type: string;
          event: string;
          id: string;
          on_behalf_company_id: string | null;
          on_behalf_role: string | null;
          platform: string;
          sha256: string;
          user_id: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          app_version?: string | null;
          created_at?: string;
          doc_type: string;
          event: string;
          id?: string;
          on_behalf_company_id?: string | null;
          on_behalf_role?: string | null;
          platform: string;
          sha256: string;
          user_id: string;
          version: string;
        };
        Update: {
          app_version?: string | null;
          created_at?: string;
          doc_type?: string;
          event?: string;
          id?: string;
          on_behalf_company_id?: string | null;
          on_behalf_role?: string | null;
          platform?: string;
          sha256?: string;
          user_id?: string;
          version?: string;
        };
        Relationships: [];
      };
      legal_settings: {
        Row: {
          enforcement: boolean;
          id: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          enforcement?: boolean;
          id: number;
          updated_at?: string;
        };
        Update: {
          enforcement?: boolean;
          id?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          is_read: boolean;
          link_to: string | null;
          message: string | null;
          title: string;
          type: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          is_read?: boolean;
          link_to?: string | null;
          message?: string | null;
          title: string;
          type: string;
          user_id?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          is_read?: boolean;
          link_to?: string | null;
          message?: string | null;
          title?: string;
          type?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_allocations: {
        Row: {
          amount_applied: number;
          company_id: string;
          created_at: string;
          discount_amount: number;
          doc_id: string;
          doc_type: string;
          id: string;
          payment_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_applied: number;
          company_id: string;
          created_at?: string;
          discount_amount?: number;
          doc_id: string;
          doc_type: string;
          id?: string;
          payment_id: string;
        };
        Update: {
          amount_applied?: number;
          company_id?: string;
          created_at?: string;
          discount_amount?: number;
          doc_id?: string;
          doc_type?: string;
          id?: string;
          payment_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_allocations_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_methods: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          name_ar: string | null;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          name_ar?: string | null;
          type: string;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_ar?: string | null;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_methods_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_provider_configs: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          mode: string;
          provider: string;
          public_config: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          mode?: string;
          provider: string;
          public_config?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          mode?: string;
          provider?: string;
          public_config?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          allocation_status: string | null;
          amount: number;
          bank_account_id: string | null;
          classification: string;
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          exchange_rate: number;
          id: string;
          is_opening: boolean;
          notes: string | null;
          payment_method_id: string | null;
          payment_number: string;
          reference: string | null;
          source_doc_id: string | null;
          source_doc_type: string | null;
          status: string;
          type: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          allocation_status?: string | null;
          amount: number;
          bank_account_id?: string | null;
          classification: string;
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          exchange_rate?: number;
          id?: string;
          is_opening?: boolean;
          notes?: string | null;
          payment_method_id?: string | null;
          payment_number: string;
          reference?: string | null;
          source_doc_id?: string | null;
          source_doc_type?: string | null;
          status?: string;
          type: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          allocation_status?: string | null;
          amount?: number;
          bank_account_id?: string | null;
          classification?: string;
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          exchange_rate?: number;
          id?: string;
          is_opening?: boolean;
          notes?: string | null;
          payment_method_id?: string | null;
          payment_number?: string;
          reference?: string | null;
          source_doc_id?: string | null;
          source_doc_type?: string | null;
          status?: string;
          type?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payments_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_payment_method_id_fkey';
            columns: ['payment_method_id'];
            isOneToOne: false;
            referencedRelation: 'payment_methods';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      payroll_gratuity_accruals: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          employee_id: string;
          id: string;
          run_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          company_id: string;
          created_at?: string;
          employee_id: string;
          id?: string;
          run_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          employee_id?: string;
          id?: string;
          run_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payroll_gratuity_accruals_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_gratuity_accruals_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_gratuity_accruals_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'payroll_runs';
            referencedColumns: ['id'];
          },
        ];
      };
      payroll_line_components: {
        Row: {
          amount: number;
          code: string;
          company_id: string;
          component_id: string | null;
          created_at: string;
          detail: Json | null;
          id: string;
          kind: string;
          name: string;
          run_item_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          code: string;
          company_id: string;
          component_id?: string | null;
          created_at?: string;
          detail?: Json | null;
          id?: string;
          kind: string;
          name: string;
          run_item_id: string;
        };
        Update: {
          amount?: number;
          code?: string;
          company_id?: string;
          component_id?: string | null;
          created_at?: string;
          detail?: Json | null;
          id?: string;
          kind?: string;
          name?: string;
          run_item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payroll_line_components_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_line_components_component_id_fkey';
            columns: ['component_id'];
            isOneToOne: false;
            referencedRelation: 'salary_components';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_line_components_run_item_id_fkey';
            columns: ['run_item_id'];
            isOneToOne: false;
            referencedRelation: 'payroll_run_items';
            referencedColumns: ['id'];
          },
        ];
      };
      payroll_run_items: {
        Row: {
          basic_salary: number;
          bonus: number;
          branch_id: string | null;
          calc: Json | null;
          company_id: string;
          created_at: string;
          deductions: number;
          employee_id: string;
          housing_allowance: number;
          id: string;
          loan_repayment: number;
          notes: string | null;
          ot_hours_holiday: number;
          ot_hours_normal: number;
          ot_hours_rest: number;
          other_allowance: number;
          overtime: number;
          run_id: string;
          social_employee: number;
          social_employer: number;
          transport_allowance: number;
        };
        ComputedFields: never;
        Insert: {
          basic_salary?: number;
          bonus?: number;
          branch_id?: string | null;
          calc?: Json | null;
          company_id: string;
          created_at?: string;
          deductions?: number;
          employee_id: string;
          housing_allowance?: number;
          id?: string;
          loan_repayment?: number;
          notes?: string | null;
          ot_hours_holiday?: number;
          ot_hours_normal?: number;
          ot_hours_rest?: number;
          other_allowance?: number;
          overtime?: number;
          run_id: string;
          social_employee?: number;
          social_employer?: number;
          transport_allowance?: number;
        };
        Update: {
          basic_salary?: number;
          bonus?: number;
          branch_id?: string | null;
          calc?: Json | null;
          company_id?: string;
          created_at?: string;
          deductions?: number;
          employee_id?: string;
          housing_allowance?: number;
          id?: string;
          loan_repayment?: number;
          notes?: string | null;
          ot_hours_holiday?: number;
          ot_hours_normal?: number;
          ot_hours_rest?: number;
          other_allowance?: number;
          overtime?: number;
          run_id?: string;
          social_employee?: number;
          social_employer?: number;
          transport_allowance?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'payroll_run_items_branch_id_fkey';
            columns: ['branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_run_items_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_run_items_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_run_items_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'payroll_runs';
            referencedColumns: ['id'];
          },
        ];
      };
      payroll_runs: {
        Row: {
          bank_account_id: string | null;
          company_id: string;
          created_at: string;
          date: string;
          id: string;
          journal_entry_id: string | null;
          notes: string | null;
          payment_journal_entry_id: string | null;
          period_month: number;
          period_year: number;
          run_number: string;
          status: string;
          total_deductions: number;
          total_gratuity: number;
          total_gross: number;
          total_loan_repayment: number;
          total_net: number;
          total_social_employee: number;
          total_social_employer: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bank_account_id?: string | null;
          company_id: string;
          created_at?: string;
          date: string;
          id?: string;
          journal_entry_id?: string | null;
          notes?: string | null;
          payment_journal_entry_id?: string | null;
          period_month: number;
          period_year: number;
          run_number: string;
          status?: string;
          total_deductions?: number;
          total_gratuity?: number;
          total_gross?: number;
          total_loan_repayment?: number;
          total_net?: number;
          total_social_employee?: number;
          total_social_employer?: number;
          updated_at?: string;
        };
        Update: {
          bank_account_id?: string | null;
          company_id?: string;
          created_at?: string;
          date?: string;
          id?: string;
          journal_entry_id?: string | null;
          notes?: string | null;
          payment_journal_entry_id?: string | null;
          period_month?: number;
          period_year?: number;
          run_number?: string;
          status?: string;
          total_deductions?: number;
          total_gratuity?: number;
          total_gross?: number;
          total_loan_repayment?: number;
          total_net?: number;
          total_social_employee?: number;
          total_social_employer?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payroll_runs_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_runs_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_runs_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_runs_payment_journal_entry_id_fkey';
            columns: ['payment_journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      payroll_social_contributions: {
        Row: {
          company_id: string;
          created_at: string;
          employee_amount: number;
          employee_id: string;
          employee_pct: number;
          employer_amount: number;
          employer_pct: number;
          id: string;
          run_id: string;
          run_item_id: string;
          scheme_code: string;
          scheme_name: string;
          wage: number;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          employee_amount: number;
          employee_id: string;
          employee_pct: number;
          employer_amount: number;
          employer_pct: number;
          id?: string;
          run_id: string;
          run_item_id: string;
          scheme_code: string;
          scheme_name: string;
          wage: number;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          employee_amount?: number;
          employee_id?: string;
          employee_pct?: number;
          employer_amount?: number;
          employer_pct?: number;
          id?: string;
          run_id?: string;
          run_item_id?: string;
          scheme_code?: string;
          scheme_name?: string;
          wage?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'payroll_social_contributions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_social_contributions_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_social_contributions_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'payroll_runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payroll_social_contributions_run_item_id_fkey';
            columns: ['run_item_id'];
            isOneToOne: false;
            referencedRelation: 'payroll_run_items';
            referencedColumns: ['id'];
          },
        ];
      };
      pdc_cheques: {
        Row: {
          amount: number;
          bank_name: string | null;
          cheque_number: string;
          company_id: string;
          contact_id: string;
          created_at: string;
          currency: string;
          deposit_account_id: string | null;
          due_date: string;
          id: string;
          issue_date: string;
          linked_payment_id: string | null;
          notes: string | null;
          pdc_number: string;
          status: string;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_name?: string | null;
          cheque_number: string;
          company_id: string;
          contact_id: string;
          created_at?: string;
          currency: string;
          deposit_account_id?: string | null;
          due_date: string;
          id?: string;
          issue_date: string;
          linked_payment_id?: string | null;
          notes?: string | null;
          pdc_number: string;
          status?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          bank_name?: string | null;
          cheque_number?: string;
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          currency?: string;
          deposit_account_id?: string | null;
          due_date?: string;
          id?: string;
          issue_date?: string;
          linked_payment_id?: string | null;
          notes?: string | null;
          pdc_number?: string;
          status?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pdc_cheques_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pdc_cheques_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pdc_cheques_deposit_account_id_fkey';
            columns: ['deposit_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pdc_cheques_linked_payment_id_fkey';
            columns: ['linked_payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
        ];
      };
      platform_admins: {
        Row: {
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'platform_admins_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      platform_deletion_log: {
        Row: {
          company_id: string | null;
          executed_at: string;
          executed_by: unknown;
          id: string;
          kind: string;
          request_ref: string;
          rows_deleted: NonNullable<Json>;
          storage: NonNullable<Json>;
          subject_id: string;
          users_removed: number;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          executed_at?: string;
          executed_by?: unknown;
          id?: string;
          kind: string;
          request_ref: string;
          rows_deleted?: NonNullable<Json>;
          storage?: NonNullable<Json>;
          subject_id: string;
          users_removed?: number;
        };
        Update: {
          company_id?: string | null;
          executed_at?: string;
          executed_by?: unknown;
          id?: string;
          kind?: string;
          request_ref?: string;
          rows_deleted?: NonNullable<Json>;
          storage?: NonNullable<Json>;
          subject_id?: string;
          users_removed?: number;
        };
        Relationships: [];
      };
      pos_sessions: {
        Row: {
          cash_variance: number | null;
          closed_at: string | null;
          closing_cash_counted: number | null;
          closing_cash_expected: number | null;
          company_id: string;
          created_at: string;
          id: string;
          notes: string | null;
          opened_at: string;
          opening_cash: number;
          session_number: string;
          status: string;
          total_sales_amount: number | null;
          total_sales_count: number | null;
          updated_at: string;
          user_id: string;
          variance_reason: string | null;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          cash_variance?: number | null;
          closed_at?: string | null;
          closing_cash_counted?: number | null;
          closing_cash_expected?: number | null;
          company_id: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          opened_at: string;
          opening_cash: number;
          session_number: string;
          status?: string;
          total_sales_amount?: number | null;
          total_sales_count?: number | null;
          updated_at?: string;
          user_id: string;
          variance_reason?: string | null;
          warehouse_id: string;
        };
        Update: {
          cash_variance?: number | null;
          closed_at?: string | null;
          closing_cash_counted?: number | null;
          closing_cash_expected?: number | null;
          company_id?: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          opened_at?: string;
          opening_cash?: number;
          session_number?: string;
          status?: string;
          total_sales_amount?: number | null;
          total_sales_count?: number | null;
          updated_at?: string;
          user_id?: string;
          variance_reason?: string | null;
          warehouse_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pos_sessions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pos_sessions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pos_sessions_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      price_levels: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_default: boolean;
          markup_percent: number | null;
          name: string;
          name_ar: string | null;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          markup_percent?: number | null;
          name: string;
          name_ar?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          markup_percent?: number | null;
          name?: string;
          name_ar?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'price_levels_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      print_template_defaults: {
        Row: {
          company_id: string;
          document_type: string;
          template_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          document_type: string;
          template_id: string;
        };
        Update: {
          company_id?: string;
          document_type?: string;
          template_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'print_template_defaults_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'print_template_defaults_template_id_fkey';
            columns: ['template_id'];
            isOneToOne: false;
            referencedRelation: 'print_templates';
            referencedColumns: ['id'];
          },
        ];
      };
      print_templates: {
        Row: {
          accent_color: string;
          company_id: string;
          created_at: string;
          font_family: string;
          font_size: string;
          id: string;
          is_default: boolean;
          logo_position: string;
          logo_size: string;
          name: string;
          primary_color: string;
          secondary_color: string;
          settings: NonNullable<Json>;
          template_style: string;
          text_color: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accent_color?: string;
          company_id: string;
          created_at?: string;
          font_family?: string;
          font_size?: string;
          id?: string;
          is_default?: boolean;
          logo_position?: string;
          logo_size?: string;
          name: string;
          primary_color?: string;
          secondary_color?: string;
          settings?: NonNullable<Json>;
          template_style?: string;
          text_color?: string;
          updated_at?: string;
        };
        Update: {
          accent_color?: string;
          company_id?: string;
          created_at?: string;
          font_family?: string;
          font_size?: string;
          id?: string;
          is_default?: boolean;
          logo_position?: string;
          logo_size?: string;
          name?: string;
          primary_color?: string;
          secondary_color?: string;
          settings?: NonNullable<Json>;
          template_style?: string;
          text_color?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'print_templates_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      product_compatibility: {
        Row: {
          created_at: string;
          engine: string | null;
          generation_id: string | null;
          id: string;
          make_id: string;
          model_id: string | null;
          notes: string | null;
          product_id: string;
          variant_id: string | null;
          year_from: number | null;
          year_to: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          engine?: string | null;
          generation_id?: string | null;
          id?: string;
          make_id: string;
          model_id?: string | null;
          notes?: string | null;
          product_id: string;
          variant_id?: string | null;
          year_from?: number | null;
          year_to?: number | null;
        };
        Update: {
          created_at?: string;
          engine?: string | null;
          generation_id?: string | null;
          id?: string;
          make_id?: string;
          model_id?: string | null;
          notes?: string | null;
          product_id?: string;
          variant_id?: string | null;
          year_from?: number | null;
          year_to?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'product_compatibility_generation_id_fkey';
            columns: ['generation_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_generations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_compatibility_make_id_fkey';
            columns: ['make_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_makes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_compatibility_model_id_fkey';
            columns: ['model_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_models';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_compatibility_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_compatibility_variant_id_fkey';
            columns: ['variant_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_variants';
            referencedColumns: ['id'];
          },
        ];
      };
      product_price_levels: {
        Row: {
          created_at: string;
          id: string;
          price: number;
          price_level_id: string;
          product_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          price: number;
          price_level_id: string;
          product_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          price?: number;
          price_level_id?: string;
          product_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'product_price_levels_price_level_id_fkey';
            columns: ['price_level_id'];
            isOneToOne: false;
            referencedRelation: 'price_levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_price_levels_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      product_serials: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          notes: string | null;
          product_id: string;
          purchase_bill_id: string | null;
          purchase_date: string | null;
          sale_date: string | null;
          sale_invoice_id: string | null;
          serial_number: string;
          status: string;
          updated_at: string;
          warehouse_id: string | null;
          warranty_expiry: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          product_id: string;
          purchase_bill_id?: string | null;
          purchase_date?: string | null;
          sale_date?: string | null;
          sale_invoice_id?: string | null;
          serial_number: string;
          status: string;
          updated_at?: string;
          warehouse_id?: string | null;
          warranty_expiry?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          product_id?: string;
          purchase_bill_id?: string | null;
          purchase_date?: string | null;
          sale_date?: string | null;
          sale_invoice_id?: string | null;
          serial_number?: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string | null;
          warranty_expiry?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'product_serials_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_serials_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_serials_purchase_bill_id_fkey';
            columns: ['purchase_bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_serials_sale_invoice_id_fkey';
            columns: ['sale_invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_serials_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      product_supplier_codes: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          last_purchase_date: string | null;
          last_purchase_price: number | null;
          lead_time_days: number | null;
          min_order_qty: number | null;
          payment_terms_days: number | null;
          product_id: string;
          supplier_id: string;
          supplier_sku: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          last_purchase_date?: string | null;
          last_purchase_price?: number | null;
          lead_time_days?: number | null;
          min_order_qty?: number | null;
          payment_terms_days?: number | null;
          product_id: string;
          supplier_id: string;
          supplier_sku: string;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          last_purchase_date?: string | null;
          last_purchase_price?: number | null;
          lead_time_days?: number | null;
          min_order_qty?: number | null;
          payment_terms_days?: number | null;
          product_id?: string;
          supplier_id?: string;
          supplier_sku?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'product_supplier_codes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_supplier_codes_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_supplier_codes_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
        ];
      };
      product_units: {
        Row: {
          barcode: string | null;
          company_id: string;
          created_at: string;
          created_by: string | null;
          factor: number;
          for_purchases: boolean;
          for_sales: boolean;
          id: string;
          is_active: boolean;
          name: string;
          name_ar: string | null;
          product_id: string;
          purchase_price: number | null;
          selling_price: number | null;
          sort_order: number;
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          barcode?: string | null;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          factor: number;
          for_purchases?: boolean;
          for_sales?: boolean;
          id?: string;
          is_active?: boolean;
          name: string;
          name_ar?: string | null;
          product_id: string;
          purchase_price?: number | null;
          selling_price?: number | null;
          sort_order?: number;
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          barcode?: string | null;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          factor?: number;
          for_purchases?: boolean;
          for_sales?: boolean;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_ar?: string | null;
          product_id?: string;
          purchase_price?: number | null;
          selling_price?: number | null;
          sort_order?: number;
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'product_units_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_units_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'product_units_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      products: {
        Row: {
          attributes: NonNullable<Json>;
          barcode: string | null;
          brand_id: string | null;
          category_id: string | null;
          company_id: string;
          country_of_origin: string | null;
          created_at: string;
          default_aisle: string | null;
          default_bin: string | null;
          default_exemption_reason_code: string | null;
          default_tax_treatment: string | null;
          description: string | null;
          description_ar: string | null;
          hsn_code: string | null;
          id: string;
          image_urls: string[] | null;
          is_active: boolean;
          is_excise: boolean;
          max_stock_level: number | null;
          min_stock_level: number;
          name: string;
          name_ar: string | null;
          no_part_number: boolean;
          oe_number: string | null;
          purchase_account_id: string | null;
          quality_tier: string | null;
          replacement_numbers: string[] | null;
          requires_serial: boolean;
          selling_price: number;
          shared_number_ok: boolean;
          sku: string;
          tax_category: string;
          type: string;
          unit_id: string | null;
          updated_at: string;
          weight_kg: number | null;
        };
        ComputedFields: never;
        Insert: {
          attributes?: NonNullable<Json>;
          barcode?: string | null;
          brand_id?: string | null;
          category_id?: string | null;
          company_id: string;
          country_of_origin?: string | null;
          created_at?: string;
          default_aisle?: string | null;
          default_bin?: string | null;
          default_exemption_reason_code?: string | null;
          default_tax_treatment?: string | null;
          description?: string | null;
          description_ar?: string | null;
          hsn_code?: string | null;
          id?: string;
          image_urls?: string[] | null;
          is_active?: boolean;
          is_excise?: boolean;
          max_stock_level?: number | null;
          min_stock_level?: number;
          name: string;
          name_ar?: string | null;
          no_part_number?: boolean;
          oe_number?: string | null;
          purchase_account_id?: string | null;
          quality_tier?: string | null;
          replacement_numbers?: string[] | null;
          requires_serial?: boolean;
          selling_price?: number;
          shared_number_ok?: boolean;
          sku: string;
          tax_category?: string;
          type?: string;
          unit_id?: string | null;
          updated_at?: string;
          weight_kg?: number | null;
        };
        Update: {
          attributes?: NonNullable<Json>;
          barcode?: string | null;
          brand_id?: string | null;
          category_id?: string | null;
          company_id?: string;
          country_of_origin?: string | null;
          created_at?: string;
          default_aisle?: string | null;
          default_bin?: string | null;
          default_exemption_reason_code?: string | null;
          default_tax_treatment?: string | null;
          description?: string | null;
          description_ar?: string | null;
          hsn_code?: string | null;
          id?: string;
          image_urls?: string[] | null;
          is_active?: boolean;
          is_excise?: boolean;
          max_stock_level?: number | null;
          min_stock_level?: number;
          name?: string;
          name_ar?: string | null;
          no_part_number?: boolean;
          oe_number?: string | null;
          purchase_account_id?: string | null;
          quality_tier?: string | null;
          replacement_numbers?: string[] | null;
          requires_serial?: boolean;
          selling_price?: number;
          shared_number_ok?: boolean;
          sku?: string;
          tax_category?: string;
          type?: string;
          unit_id?: string | null;
          updated_at?: string;
          weight_kg?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'products_brand_id_fkey';
            columns: ['brand_id'];
            isOneToOne: false;
            referencedRelation: 'brands';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_purchase_account_id_fkey';
            columns: ['purchase_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      profile_branches: {
        Row: {
          branch_id: string;
          company_id: string;
          created_at: string;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          company_id: string;
          created_at?: string;
          profile_id: string;
        };
        Update: {
          branch_id?: string;
          company_id?: string;
          created_at?: string;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'profile_branches_branch_same_company_fk';
            columns: ['company_id', 'branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['company_id', 'id'];
          },
          {
            foreignKeyName: 'profile_branches_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          assigned_warehouse_id: string | null;
          branch_access: string;
          company_id: string;
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          is_active: boolean;
          last_login_at: string | null;
          phone: string | null;
          role: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_warehouse_id?: string | null;
          branch_access?: string;
          company_id: string;
          created_at?: string;
          email: string;
          full_name: string;
          id: string;
          is_active?: boolean;
          last_login_at?: string | null;
          phone?: string | null;
          role?: string;
          updated_at?: string;
        };
        Update: {
          assigned_warehouse_id?: string | null;
          branch_access?: string;
          company_id?: string;
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          last_login_at?: string | null;
          phone?: string | null;
          role?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'profiles_assigned_warehouse_id_fkey';
            columns: ['assigned_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'profiles_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'profiles_id_fkey';
            columns: ['id'];
            isOneToOne: true;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      projects: {
        Row: {
          company_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string | null;
          end_date: string | null;
          estimated_cost: number;
          estimated_revenue: number;
          id: string;
          name: string;
          name_ar: string | null;
          notes: string | null;
          start_date: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          end_date?: string | null;
          estimated_cost?: number;
          estimated_revenue?: number;
          id?: string;
          name: string;
          name_ar?: string | null;
          notes?: string | null;
          start_date?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          end_date?: string | null;
          estimated_cost?: number;
          estimated_revenue?: number;
          id?: string;
          name?: string;
          name_ar?: string | null;
          notes?: string | null;
          start_date?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'projects_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'projects_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
        ];
      };
      purchase_order_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          line_subtotal: number;
          line_total: number;
          po_id: string;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_cost: number;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          po_id: string;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          po_id?: string;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost?: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'purchase_order_items_po_id_fkey';
            columns: ['po_id'];
            isOneToOne: false;
            referencedRelation: 'purchase_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_order_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_order_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_order_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      purchase_orders: {
        Row: {
          buyer_id: string | null;
          company_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          discount_amount: number;
          exchange_rate: number;
          expected_delivery_date: string | null;
          id: string;
          notes: string | null;
          po_number: string;
          prices_inclusive: boolean;
          purchaser_id: string | null;
          reference: string | null;
          status: string;
          subtotal: number;
          supplier_id: string;
          tax_amount: number;
          terms: string | null;
          terms_ar: string | null;
          total_amount: number;
          updated_at: string;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          buyer_id?: string | null;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          discount_amount?: number;
          exchange_rate?: number;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          po_number: string;
          prices_inclusive?: boolean;
          purchaser_id?: string | null;
          reference?: string | null;
          status?: string;
          subtotal?: number;
          supplier_id: string;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          buyer_id?: string | null;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          discount_amount?: number;
          exchange_rate?: number;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          po_number?: string;
          prices_inclusive?: boolean;
          purchaser_id?: string | null;
          reference?: string | null;
          status?: string;
          subtotal?: number;
          supplier_id?: string;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'purchase_orders_buyer_id_fkey';
            columns: ['buyer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_orders_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_orders_purchaser_id_fkey';
            columns: ['purchaser_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_orders_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_orders_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      purchase_return_items: {
        Row: {
          condition: string | null;
          created_at: string;
          id: string;
          product_id: string | null;
          purchase_return_id: string;
          qty_returned: number;
          restock_warehouse_id: string | null;
          unit_cost: number | null;
          vendor_bill_item_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          condition?: string | null;
          created_at?: string;
          id?: string;
          product_id?: string | null;
          purchase_return_id: string;
          qty_returned: number;
          restock_warehouse_id?: string | null;
          unit_cost?: number | null;
          vendor_bill_item_id?: string | null;
        };
        Update: {
          condition?: string | null;
          created_at?: string;
          id?: string;
          product_id?: string | null;
          purchase_return_id?: string;
          qty_returned?: number;
          restock_warehouse_id?: string | null;
          unit_cost?: number | null;
          vendor_bill_item_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'purchase_return_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_return_items_purchase_return_id_fkey';
            columns: ['purchase_return_id'];
            isOneToOne: false;
            referencedRelation: 'purchase_returns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_return_items_restock_warehouse_id_fkey';
            columns: ['restock_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_return_items_vendor_bill_item_id_fkey';
            columns: ['vendor_bill_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_bill_line_returnable';
            referencedColumns: ['vendor_bill_item_id'];
          },
          {
            foreignKeyName: 'purchase_return_items_vendor_bill_item_id_fkey';
            columns: ['vendor_bill_item_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bill_items';
            referencedColumns: ['id'];
          },
        ];
      };
      purchase_returns: {
        Row: {
          bill_id: string;
          company_id: string;
          created_at: string;
          date: string;
          debit_note_id: string | null;
          id: string;
          notes: string | null;
          reason: string | null;
          return_number: string;
          status: string;
          updated_at: string;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          bill_id: string;
          company_id: string;
          created_at?: string;
          date: string;
          debit_note_id?: string | null;
          id?: string;
          notes?: string | null;
          reason?: string | null;
          return_number: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          bill_id?: string;
          company_id?: string;
          created_at?: string;
          date?: string;
          debit_note_id?: string | null;
          id?: string;
          notes?: string | null;
          reason?: string | null;
          return_number?: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'purchase_returns_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_returns_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_returns_debit_note_id_fkey';
            columns: ['debit_note_id'];
            isOneToOne: false;
            referencedRelation: 'debit_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'purchase_returns_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      role_permissions: {
        Row: {
          company_id: string | null;
          permission: string;
          role: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          permission: string;
          role: string;
        };
        Update: {
          company_id?: string | null;
          permission?: string;
          role?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'role_permissions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      roles: {
        Row: {
          company_id: string | null;
          created_at: string;
          id: string;
          is_system: boolean;
          key: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          created_at?: string;
          id?: string;
          is_system?: boolean;
          key: string;
          name: string;
        };
        Update: {
          company_id?: string | null;
          created_at?: string;
          id?: string;
          is_system?: boolean;
          key?: string;
          name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'roles_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      salary_components: {
        Row: {
          calc: string;
          code: string;
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          kind: string;
          name: string;
          name_ar: string | null;
          prorate: boolean;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          calc?: string;
          code: string;
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          kind: string;
          name: string;
          name_ar?: string | null;
          prorate?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          calc?: string;
          code?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          kind?: string;
          name?: string;
          name_ar?: string | null;
          prorate?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'salary_components_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_order_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          line_subtotal: number;
          line_total: number;
          order_id: string;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          order_id: string;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price: number;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          order_id?: string;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_order_items_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'sales_orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_order_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_order_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_order_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_orders: {
        Row: {
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          discount_amount: number;
          exchange_rate: number;
          expected_delivery_date: string | null;
          id: string;
          notes: string | null;
          order_number: string;
          price_level_id: string | null;
          prices_inclusive: boolean;
          project_id: string | null;
          reference: string | null;
          round_off_amount: number;
          salesperson_id: string | null;
          source_quote_id: string | null;
          status: string;
          subtotal: number;
          tax_amount: number;
          terms: string | null;
          terms_ar: string | null;
          total_amount: number;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          discount_amount?: number;
          exchange_rate?: number;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          order_number: string;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          salesperson_id?: string | null;
          source_quote_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          discount_amount?: number;
          exchange_rate?: number;
          expected_delivery_date?: string | null;
          id?: string;
          notes?: string | null;
          order_number?: string;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          salesperson_id?: string | null;
          source_quote_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_orders_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_price_level_id_fkey';
            columns: ['price_level_id'];
            isOneToOne: false;
            referencedRelation: 'price_levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_salesperson_id_fkey';
            columns: ['salesperson_id'];
            isOneToOne: false;
            referencedRelation: 'salespeople';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_source_quote_id_fkey';
            columns: ['source_quote_id'];
            isOneToOne: false;
            referencedRelation: 'sales_quotes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_orders_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_quote_items: {
        Row: {
          base_quantity: number | null;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          line_subtotal: number;
          line_total: number;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          quote_id: string;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          quote_id: string;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price: number;
        };
        Update: {
          base_quantity?: number | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          quote_id?: string;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_quote_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quote_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quote_items_quote_id_fkey';
            columns: ['quote_id'];
            isOneToOne: false;
            referencedRelation: 'sales_quotes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quote_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_quotes: {
        Row: {
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          discount_amount: number;
          exchange_rate: number;
          expiry_date: string | null;
          id: string;
          invoiced_amount: number;
          notes: string | null;
          price_level_id: string | null;
          prices_inclusive: boolean;
          project_id: string | null;
          quote_number: string;
          reference: string | null;
          round_off_amount: number;
          salesperson_id: string | null;
          status: string;
          subtotal: number;
          tax_amount: number;
          terms: string | null;
          terms_ar: string | null;
          total_amount: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          discount_amount?: number;
          exchange_rate?: number;
          expiry_date?: string | null;
          id?: string;
          invoiced_amount?: number;
          notes?: string | null;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          quote_number: string;
          reference?: string | null;
          round_off_amount?: number;
          salesperson_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          discount_amount?: number;
          exchange_rate?: number;
          expiry_date?: string | null;
          id?: string;
          invoiced_amount?: number;
          notes?: string | null;
          price_level_id?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          quote_number?: string;
          reference?: string | null;
          round_off_amount?: number;
          salesperson_id?: string | null;
          status?: string;
          subtotal?: number;
          tax_amount?: number;
          terms?: string | null;
          terms_ar?: string | null;
          total_amount?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_quotes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quotes_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quotes_price_level_id_fkey';
            columns: ['price_level_id'];
            isOneToOne: false;
            referencedRelation: 'price_levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quotes_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_quotes_salesperson_id_fkey';
            columns: ['salesperson_id'];
            isOneToOne: false;
            referencedRelation: 'salespeople';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_return_items: {
        Row: {
          condition: string | null;
          created_at: string;
          id: string;
          invoice_item_id: string | null;
          product_id: string | null;
          qty_returned: number;
          restock_warehouse_id: string | null;
          sales_return_id: string;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Insert: {
          condition?: string | null;
          created_at?: string;
          id?: string;
          invoice_item_id?: string | null;
          product_id?: string | null;
          qty_returned: number;
          restock_warehouse_id?: string | null;
          sales_return_id: string;
          unit_cost?: number | null;
        };
        Update: {
          condition?: string | null;
          created_at?: string;
          id?: string;
          invoice_item_id?: string | null;
          product_id?: string | null;
          qty_returned?: number;
          restock_warehouse_id?: string | null;
          sales_return_id?: string;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_return_items_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'invoice_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_return_items_invoice_item_id_fkey';
            columns: ['invoice_item_id'];
            isOneToOne: false;
            referencedRelation: 'v_invoice_line_returnable';
            referencedColumns: ['invoice_item_id'];
          },
          {
            foreignKeyName: 'sales_return_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_return_items_restock_warehouse_id_fkey';
            columns: ['restock_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_return_items_sales_return_id_fkey';
            columns: ['sales_return_id'];
            isOneToOne: false;
            referencedRelation: 'sales_returns';
            referencedColumns: ['id'];
          },
        ];
      };
      sales_returns: {
        Row: {
          company_id: string;
          created_at: string;
          credit_note_id: string | null;
          date: string;
          id: string;
          invoice_id: string;
          notes: string | null;
          reason: string | null;
          restocking_fee: number;
          return_number: string;
          status: string;
          updated_at: string;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          credit_note_id?: string | null;
          date: string;
          id?: string;
          invoice_id: string;
          notes?: string | null;
          reason?: string | null;
          restocking_fee?: number;
          return_number: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          credit_note_id?: string | null;
          date?: string;
          id?: string;
          invoice_id?: string;
          notes?: string | null;
          reason?: string | null;
          restocking_fee?: number;
          return_number?: string;
          status?: string;
          updated_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sales_returns_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_returns_credit_note_id_fkey';
            columns: ['credit_note_id'];
            isOneToOne: false;
            referencedRelation: 'credit_notes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_returns_invoice_id_fkey';
            columns: ['invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sales_returns_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      salespeople: {
        Row: {
          commission_pct: number;
          company_id: string;
          created_at: string;
          email: string | null;
          employee_id: string;
          id: string;
          is_active: boolean;
          name: string;
          name_ar: string | null;
          notes: string | null;
          phone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          commission_pct?: number;
          company_id: string;
          created_at?: string;
          email?: string | null;
          employee_id: string;
          id?: string;
          is_active?: boolean;
          name: string;
          name_ar?: string | null;
          notes?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          commission_pct?: number;
          company_id?: string;
          created_at?: string;
          email?: string | null;
          employee_id?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          name_ar?: string | null;
          notes?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'salespeople_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'salespeople_employee_id_fkey';
            columns: ['employee_id'];
            isOneToOne: false;
            referencedRelation: 'employees';
            referencedColumns: ['id'];
          },
        ];
      };
      setup_drafts: {
        Row: {
          company_id: string | null;
          created_at: string;
          kind: string;
          payload: NonNullable<Json>;
          step: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          created_at?: string;
          kind: string;
          payload: NonNullable<Json>;
          step: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          company_id?: string | null;
          created_at?: string;
          kind?: string;
          payload?: NonNullable<Json>;
          step?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'setup_drafts_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'setup_drafts_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      social_insurance_payments: {
        Row: {
          amount: number;
          bank_account_id: string;
          company_id: string;
          created_at: string;
          created_by: string | null;
          date: string;
          id: string;
          journal_entry_id: string | null;
          number: string;
          reference: string | null;
          scheme_code: string;
          status: string;
          updated_at: string;
          void_reason: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          bank_account_id: string;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          date: string;
          id?: string;
          journal_entry_id?: string | null;
          number: string;
          reference?: string | null;
          scheme_code: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
        };
        Update: {
          amount?: number;
          bank_account_id?: string;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          date?: string;
          id?: string;
          journal_entry_id?: string | null;
          number?: string;
          reference?: string | null;
          scheme_code?: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'social_insurance_payments_bank_account_id_fkey';
            columns: ['bank_account_id'];
            isOneToOne: false;
            referencedRelation: 'bank_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'social_insurance_payments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'social_insurance_payments_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
        ];
      };
      social_schemes: {
        Row: {
          after_years: number | null;
          code: string;
          company_id: string;
          country_code: string | null;
          created_at: string;
          employee_pct: number;
          employer_pct: number;
          employer_pct_after: number | null;
          id: string;
          is_active: boolean;
          max_wage: number | null;
          name: string;
          name_ar: string | null;
          needs_verification: boolean;
          sort_order: number;
          source_note: string | null;
          updated_at: string;
          wage_base: string;
          wage_cap: number | null;
        };
        ComputedFields: never;
        Insert: {
          after_years?: number | null;
          code: string;
          company_id: string;
          country_code?: string | null;
          created_at?: string;
          employee_pct?: number;
          employer_pct?: number;
          employer_pct_after?: number | null;
          id?: string;
          is_active?: boolean;
          max_wage?: number | null;
          name: string;
          name_ar?: string | null;
          needs_verification?: boolean;
          sort_order?: number;
          source_note?: string | null;
          updated_at?: string;
          wage_base?: string;
          wage_cap?: number | null;
        };
        Update: {
          after_years?: number | null;
          code?: string;
          company_id?: string;
          country_code?: string | null;
          created_at?: string;
          employee_pct?: number;
          employer_pct?: number;
          employer_pct_after?: number | null;
          id?: string;
          is_active?: boolean;
          max_wage?: number | null;
          name?: string;
          name_ar?: string | null;
          needs_verification?: boolean;
          sort_order?: number;
          source_note?: string | null;
          updated_at?: string;
          wage_base?: string;
          wage_cap?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'social_schemes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_ledger: {
        Row: {
          company_id: string;
          created_at: string;
          date: string;
          direction: number;
          id: string;
          notes: string | null;
          product_id: string;
          quantity: number;
          related_doc_id: string | null;
          related_doc_type: string | null;
          reversal_of_id: string | null;
          running_avg_cost: number | null;
          running_qty: number | null;
          seq: number;
          total_cost: number;
          type: string;
          unit_cost: number;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          date: string;
          direction: number;
          id?: string;
          notes?: string | null;
          product_id: string;
          quantity: number;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
          running_avg_cost?: number | null;
          running_qty?: number | null;
          seq?: number;
          total_cost: number;
          type: string;
          unit_cost: number;
          warehouse_id: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          date?: string;
          direction?: number;
          id?: string;
          notes?: string | null;
          product_id?: string;
          quantity?: number;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
          running_avg_cost?: number | null;
          running_qty?: number | null;
          seq?: number;
          total_cost?: number;
          type?: string;
          unit_cost?: number;
          warehouse_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_ledger_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'stock_active';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'stock_ledger';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_repack_items: {
        Row: {
          company_id: string;
          created_at: string;
          id: string;
          kind: string;
          product_id: string;
          quantity: number;
          repack_id: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          product_id: string;
          quantity: number;
          repack_id: string;
          sort_order?: number;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          product_id?: string;
          quantity?: number;
          repack_id?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_repack_items_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_repack_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_repack_items_repack_id_fkey';
            columns: ['repack_id'];
            isOneToOne: false;
            referencedRelation: 'stock_repacks';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_repacks: {
        Row: {
          company_id: string;
          created_at: string;
          created_by: string | null;
          date: string;
          id: string;
          notes: string | null;
          output_product_id: string;
          output_quantity: number;
          repack_number: string;
          status: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          date: string;
          id?: string;
          notes?: string | null;
          output_product_id: string;
          output_quantity: number;
          repack_number: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id: string;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          date?: string;
          id?: string;
          notes?: string | null;
          output_product_id?: string;
          output_quantity?: number;
          repack_number?: string;
          status?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warehouse_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_repacks_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_repacks_output_product_id_fkey';
            columns: ['output_product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_repacks_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_transfer_items: {
        Row: {
          created_at: string;
          id: string;
          notes: string | null;
          product_id: string;
          quantity: number;
          transfer_id: string;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          notes?: string | null;
          product_id: string;
          quantity: number;
          transfer_id: string;
          unit_cost?: number | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          notes?: string | null;
          product_id?: string;
          quantity?: number;
          transfer_id?: string;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_transfer_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_transfer_items_transfer_id_fkey';
            columns: ['transfer_id'];
            isOneToOne: false;
            referencedRelation: 'stock_transfers';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_transfers: {
        Row: {
          company_id: string;
          created_at: string;
          date: string;
          from_warehouse_id: string;
          id: string;
          notes: string | null;
          status: string;
          to_warehouse_id: string;
          transfer_number: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          company_id: string;
          created_at?: string;
          date: string;
          from_warehouse_id: string;
          id?: string;
          notes?: string | null;
          status?: string;
          to_warehouse_id: string;
          transfer_number: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          company_id?: string;
          created_at?: string;
          date?: string;
          from_warehouse_id?: string;
          id?: string;
          notes?: string | null;
          status?: string;
          to_warehouse_id?: string;
          transfer_number?: string;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_transfers_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_transfers_from_warehouse_id_fkey';
            columns: ['from_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_transfers_to_warehouse_id_fkey';
            columns: ['to_warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_transfers_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      subscription_history: {
        Row: {
          actor: string;
          company_id: string;
          created_at: string;
          from_status: string | null;
          id: string;
          metadata: NonNullable<Json>;
          reason: string | null;
          subscription_id: string | null;
          to_status: string;
        };
        ComputedFields: never;
        Insert: {
          actor?: string;
          company_id: string;
          created_at?: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          reason?: string | null;
          subscription_id?: string | null;
          to_status: string;
        };
        Update: {
          actor?: string;
          company_id?: string;
          created_at?: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          reason?: string | null;
          subscription_id?: string | null;
          to_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'subscription_history_subscription_id_fkey';
            columns: ['subscription_id'];
            isOneToOne: false;
            referencedRelation: 'subscriptions';
            referencedColumns: ['id'];
          },
        ];
      };
      subscription_payments: {
        Row: {
          amount: number;
          company_id: string;
          created_at: string;
          currency: string;
          id: string;
          paid_at: string | null;
          provider: string;
          provider_payment_id: string | null;
          provider_subscription_id: string | null;
          raw: NonNullable<Json>;
          status: string;
          subscription_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount?: number;
          company_id: string;
          created_at?: string;
          currency?: string;
          id?: string;
          paid_at?: string | null;
          provider?: string;
          provider_payment_id?: string | null;
          provider_subscription_id?: string | null;
          raw?: NonNullable<Json>;
          status?: string;
          subscription_id?: string | null;
        };
        Update: {
          amount?: number;
          company_id?: string;
          created_at?: string;
          currency?: string;
          id?: string;
          paid_at?: string | null;
          provider?: string;
          provider_payment_id?: string | null;
          provider_subscription_id?: string | null;
          raw?: NonNullable<Json>;
          status?: string;
          subscription_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'subscription_payments_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'subscription_payments_subscription_id_fkey';
            columns: ['subscription_id'];
            isOneToOne: false;
            referencedRelation: 'subscriptions';
            referencedColumns: ['id'];
          },
        ];
      };
      subscription_plans: {
        Row: {
          code: string;
          created_at: string;
          description: string | null;
          features: NonNullable<Json>;
          half_yearly_price: number;
          id: string;
          is_active: boolean;
          monthly_price: number;
          name: string;
          price_currency: string;
          provider_plan_ids: NonNullable<Json>;
          sort_order: number;
          trial_days: number;
          updated_at: string;
          yearly_price: number;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          description?: string | null;
          features?: NonNullable<Json>;
          half_yearly_price?: number;
          id?: string;
          is_active?: boolean;
          monthly_price?: number;
          name: string;
          price_currency?: string;
          provider_plan_ids?: NonNullable<Json>;
          sort_order?: number;
          trial_days?: number;
          updated_at?: string;
          yearly_price?: number;
        };
        Update: {
          code?: string;
          created_at?: string;
          description?: string | null;
          features?: NonNullable<Json>;
          half_yearly_price?: number;
          id?: string;
          is_active?: boolean;
          monthly_price?: number;
          name?: string;
          price_currency?: string;
          provider_plan_ids?: NonNullable<Json>;
          sort_order?: number;
          trial_days?: number;
          updated_at?: string;
          yearly_price?: number;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          activated_at: string | null;
          amount: number | null;
          billing_cycle: string | null;
          cancel_at_period_end: boolean;
          cancelled_at: string | null;
          company_id: string;
          created_at: string;
          currency: string | null;
          current_period_end: string | null;
          current_period_start: string | null;
          grace_until: string | null;
          grandfathered: boolean;
          id: string;
          next_billing_date: string | null;
          plan_id: string | null;
          provider: string;
          provider_subscription_id: string | null;
          status: string;
          terms_accepted_at: string | null;
          trial_end: string | null;
          trial_start: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activated_at?: string | null;
          amount?: number | null;
          billing_cycle?: string | null;
          cancel_at_period_end?: boolean;
          cancelled_at?: string | null;
          company_id: string;
          created_at?: string;
          currency?: string | null;
          current_period_end?: string | null;
          current_period_start?: string | null;
          grace_until?: string | null;
          grandfathered?: boolean;
          id?: string;
          next_billing_date?: string | null;
          plan_id?: string | null;
          provider?: string;
          provider_subscription_id?: string | null;
          status?: string;
          terms_accepted_at?: string | null;
          trial_end?: string | null;
          trial_start?: string | null;
          updated_at?: string;
        };
        Update: {
          activated_at?: string | null;
          amount?: number | null;
          billing_cycle?: string | null;
          cancel_at_period_end?: boolean;
          cancelled_at?: string | null;
          company_id?: string;
          created_at?: string;
          currency?: string | null;
          current_period_end?: string | null;
          current_period_start?: string | null;
          grace_until?: string | null;
          grandfathered?: boolean;
          id?: string;
          next_billing_date?: string | null;
          plan_id?: string | null;
          provider?: string;
          provider_subscription_id?: string | null;
          status?: string;
          terms_accepted_at?: string | null;
          trial_end?: string | null;
          trial_start?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'subscriptions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'subscriptions_plan_id_fkey';
            columns: ['plan_id'];
            isOneToOne: false;
            referencedRelation: 'subscription_plans';
            referencedColumns: ['id'];
          },
        ];
      };
      support_activity: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_type: string;
          created_at: string;
          id: string;
          new_value: string | null;
          previous_value: string | null;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_type: string;
          created_at?: string;
          id?: string;
          new_value?: string | null;
          previous_value?: string | null;
          ticket_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_type?: string;
          created_at?: string;
          id?: string;
          new_value?: string | null;
          previous_value?: string | null;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'support_activity_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_activity_ticket_id_fkey';
            columns: ['ticket_id'];
            isOneToOne: false;
            referencedRelation: 'support_tickets';
            referencedColumns: ['id'];
          },
        ];
      };
      support_attachments: {
        Row: {
          created_at: string;
          file_size: number;
          id: string;
          message_id: string | null;
          mime_type: string;
          original_filename: string;
          storage_path: string;
          ticket_id: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          file_size: number;
          id?: string;
          message_id?: string | null;
          mime_type: string;
          original_filename: string;
          storage_path: string;
          ticket_id: string;
          uploaded_by?: string | null;
        };
        Update: {
          created_at?: string;
          file_size?: number;
          id?: string;
          message_id?: string | null;
          mime_type?: string;
          original_filename?: string;
          storage_path?: string;
          ticket_id?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'support_attachments_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: false;
            referencedRelation: 'support_messages';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_attachments_ticket_id_fkey';
            columns: ['ticket_id'];
            isOneToOne: false;
            referencedRelation: 'support_tickets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_attachments_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      support_messages: {
        Row: {
          created_at: string;
          id: string;
          message: string;
          sender_id: string | null;
          sender_type: string;
          ticket_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          message: string;
          sender_id?: string | null;
          sender_type: string;
          ticket_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          message?: string;
          sender_id?: string | null;
          sender_type?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'support_messages_sender_id_fkey';
            columns: ['sender_id'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_messages_ticket_id_fkey';
            columns: ['ticket_id'];
            isOneToOne: false;
            referencedRelation: 'support_tickets';
            referencedColumns: ['id'];
          },
        ];
      };
      support_operators: {
        Row: {
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'support_operators_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      support_tickets: {
        Row: {
          assigned_to: string | null;
          category: string;
          client_request_id: string | null;
          closed_at: string | null;
          company_id: string;
          contact_preference: string;
          created_at: string;
          created_by: string;
          description: string;
          id: string;
          last_operator_message_at: string | null;
          last_user_message_at: string;
          module: string | null;
          operator_last_read_at: string | null;
          priority: string;
          resolved_at: string | null;
          status: string;
          subject: string;
          ticket_number: string;
          updated_at: string;
          user_last_read_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_to?: string | null;
          category: string;
          client_request_id?: string | null;
          closed_at?: string | null;
          company_id: string;
          contact_preference?: string;
          created_at?: string;
          created_by: string;
          description: string;
          id?: string;
          last_operator_message_at?: string | null;
          last_user_message_at?: string;
          module?: string | null;
          operator_last_read_at?: string | null;
          priority?: string;
          resolved_at?: string | null;
          status?: string;
          subject: string;
          ticket_number: string;
          updated_at?: string;
          user_last_read_at?: string;
        };
        Update: {
          assigned_to?: string | null;
          category?: string;
          client_request_id?: string | null;
          closed_at?: string | null;
          company_id?: string;
          contact_preference?: string;
          created_at?: string;
          created_by?: string;
          description?: string;
          id?: string;
          last_operator_message_at?: string | null;
          last_user_message_at?: string;
          module?: string | null;
          operator_last_read_at?: string | null;
          priority?: string;
          resolved_at?: string | null;
          status?: string;
          subject?: string;
          ticket_number?: string;
          updated_at?: string;
          user_last_read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'support_tickets_assigned_to_fkey';
            columns: ['assigned_to'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_tickets_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'support_tickets_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      tax_filings: {
        Row: {
          boxes: NonNullable<Json>;
          company_id: string;
          created_at: string;
          created_by: string | null;
          filed_at: string | null;
          filed_by: string | null;
          id: string;
          input_tax: number;
          jurisdiction: string;
          net_payable: number;
          notes: string | null;
          output_tax: number;
          period_end: string;
          period_start: string;
          period_type: string;
          prior_lock_date: string | null;
          reconciliation: NonNullable<Json>;
          reference_number: string | null;
          reopened_at: string | null;
          reopened_by: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          boxes?: NonNullable<Json>;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          id?: string;
          input_tax?: number;
          jurisdiction: string;
          net_payable?: number;
          notes?: string | null;
          output_tax?: number;
          period_end: string;
          period_start: string;
          period_type: string;
          prior_lock_date?: string | null;
          reconciliation?: NonNullable<Json>;
          reference_number?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          boxes?: NonNullable<Json>;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          id?: string;
          input_tax?: number;
          jurisdiction?: string;
          net_payable?: number;
          notes?: string | null;
          output_tax?: number;
          period_end?: string;
          period_start?: string;
          period_type?: string;
          prior_lock_date?: string | null;
          reconciliation?: NonNullable<Json>;
          reference_number?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tax_filings_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      tax_profiles: {
        Row: {
          country: string;
          created_at: string;
          default_rate: number;
          id: string;
          is_active: boolean;
          place_of_supply_state: string | null;
          seller_tax_number: string | null;
          split_rules: NonNullable<Json>;
          tax_label: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          country: string;
          created_at?: string;
          default_rate?: number;
          id?: string;
          is_active?: boolean;
          place_of_supply_state?: string | null;
          seller_tax_number?: string | null;
          split_rules?: NonNullable<Json>;
          tax_label: string;
          updated_at?: string;
        };
        Update: {
          country?: string;
          created_at?: string;
          default_rate?: number;
          id?: string;
          is_active?: boolean;
          place_of_supply_state?: string | null;
          seller_tax_number?: string | null;
          split_rules?: NonNullable<Json>;
          tax_label?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tax_rates: {
        Row: {
          coa_input_account_id: string | null;
          coa_output_account_id: string | null;
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          rate: number;
          tax_type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          coa_input_account_id?: string | null;
          coa_output_account_id?: string | null;
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          rate: number;
          tax_type: string;
          updated_at?: string;
        };
        Update: {
          coa_input_account_id?: string | null;
          coa_output_account_id?: string | null;
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          rate?: number;
          tax_type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tax_rates_coa_input_account_id_fkey';
            columns: ['coa_input_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tax_rates_coa_output_account_id_fkey';
            columns: ['coa_output_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tax_rates_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      tds_deductions: {
        Row: {
          amount: number;
          ap_account_code: string;
          base_amount: number;
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          deduction_date: string;
          id: string;
          journal_entry_id: string | null;
          notes: string | null;
          rate: number;
          rate_reason: string;
          reversed_at: string | null;
          reversed_by: string | null;
          reversed_je_id: string | null;
          section_code: string;
          status: string;
          tds_account_code: string;
          vendor_bill_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          ap_account_code?: string;
          base_amount: number;
          company_id: string;
          contact_id: string;
          created_at?: string;
          created_by?: string | null;
          deduction_date: string;
          id?: string;
          journal_entry_id?: string | null;
          notes?: string | null;
          rate: number;
          rate_reason?: string;
          reversed_at?: string | null;
          reversed_by?: string | null;
          reversed_je_id?: string | null;
          section_code: string;
          status?: string;
          tds_account_code?: string;
          vendor_bill_id: string;
        };
        Update: {
          amount?: number;
          ap_account_code?: string;
          base_amount?: number;
          company_id?: string;
          contact_id?: string;
          created_at?: string;
          created_by?: string | null;
          deduction_date?: string;
          id?: string;
          journal_entry_id?: string | null;
          notes?: string | null;
          rate?: number;
          rate_reason?: string;
          reversed_at?: string | null;
          reversed_by?: string | null;
          reversed_je_id?: string | null;
          section_code?: string;
          status?: string;
          tds_account_code?: string;
          vendor_bill_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tds_deductions_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tds_deductions_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tds_deductions_vendor_bill_id_fkey';
            columns: ['vendor_bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
        ];
      };
      tds_sections: {
        Row: {
          annual_threshold: number;
          code: string;
          company_id: string;
          created_at: string;
          description: string;
          effective_from: string;
          id: string;
          is_active: boolean;
          rate_individual: number;
          rate_other: number;
          single_threshold: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          annual_threshold?: number;
          code: string;
          company_id: string;
          created_at?: string;
          description: string;
          effective_from?: string;
          id?: string;
          is_active?: boolean;
          rate_individual: number;
          rate_other: number;
          single_threshold?: number;
          updated_at?: string;
        };
        Update: {
          annual_threshold?: number;
          code?: string;
          company_id?: string;
          created_at?: string;
          description?: string;
          effective_from?: string;
          id?: string;
          is_active?: boolean;
          rate_individual?: number;
          rate_other?: number;
          single_threshold?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tds_sections_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      units_of_measure: {
        Row: {
          allows_decimals: boolean | null;
          code: string;
          company_id: string;
          created_at: string;
          id: string;
          name: string;
          name_ar: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          allows_decimals?: boolean | null;
          code: string;
          company_id: string;
          created_at?: string;
          id?: string;
          name: string;
          name_ar?: string | null;
          updated_at?: string;
        };
        Update: {
          allows_decimals?: boolean | null;
          code?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          name_ar?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'units_of_measure_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      user_permission_overrides: {
        Row: {
          created_at: string;
          mode: string;
          permission: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          mode: string;
          permission: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          mode?: string;
          permission?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_permission_overrides_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_engines: {
        Row: {
          company_id: string | null;
          created_at: string;
          description: string | null;
          displacement_cc: number | null;
          engine_code: string;
          external_ref: string | null;
          external_source: string | null;
          fuel_type: string | null;
          id: string;
          is_active: boolean;
          power_hp: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          created_at?: string;
          description?: string | null;
          displacement_cc?: number | null;
          engine_code: string;
          external_ref?: string | null;
          external_source?: string | null;
          fuel_type?: string | null;
          id?: string;
          is_active?: boolean;
          power_hp?: number | null;
          updated_at?: string;
        };
        Update: {
          company_id?: string | null;
          created_at?: string;
          description?: string | null;
          displacement_cc?: number | null;
          engine_code?: string;
          external_ref?: string | null;
          external_source?: string | null;
          fuel_type?: string | null;
          id?: string;
          is_active?: boolean;
          power_hp?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_engines_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_generations: {
        Row: {
          code: string | null;
          created_at: string;
          external_ref: string | null;
          external_source: string | null;
          id: string;
          is_active: boolean;
          model_id: string;
          name: string;
          updated_at: string;
          year_from: number | null;
          year_to: number | null;
        };
        ComputedFields: never;
        Insert: {
          code?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          model_id: string;
          name: string;
          updated_at?: string;
          year_from?: number | null;
          year_to?: number | null;
        };
        Update: {
          code?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          model_id?: string;
          name?: string;
          updated_at?: string;
          year_from?: number | null;
          year_to?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_generations_model_id_fkey';
            columns: ['model_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_models';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_makes: {
        Row: {
          company_id: string | null;
          country: string | null;
          created_at: string;
          external_ref: string | null;
          external_source: string | null;
          id: string;
          is_active: boolean;
          logo_url: string | null;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          country?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          name: string;
          updated_at?: string;
        };
        Update: {
          company_id?: string | null;
          country?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          logo_url?: string | null;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_makes_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_models: {
        Row: {
          body_type: string | null;
          chassis_code: string | null;
          created_at: string;
          external_ref: string | null;
          external_source: string | null;
          id: string;
          is_active: boolean;
          make_id: string;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body_type?: string | null;
          chassis_code?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          make_id: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          body_type?: string | null;
          chassis_code?: string | null;
          created_at?: string;
          external_ref?: string | null;
          external_source?: string | null;
          id?: string;
          is_active?: boolean;
          make_id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_models_make_id_fkey';
            columns: ['make_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_makes';
            referencedColumns: ['id'];
          },
        ];
      };
      vehicle_variants: {
        Row: {
          chassis_code: string | null;
          created_at: string;
          drive_type: string | null;
          engine_id: string | null;
          external_ref: string | null;
          external_source: string | null;
          fuel_type: string | null;
          generation_id: string;
          id: string;
          is_active: boolean;
          label: string | null;
          transmission: string | null;
          updated_at: string;
          year_from: number | null;
          year_to: number | null;
        };
        ComputedFields: never;
        Insert: {
          chassis_code?: string | null;
          created_at?: string;
          drive_type?: string | null;
          engine_id?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          fuel_type?: string | null;
          generation_id: string;
          id?: string;
          is_active?: boolean;
          label?: string | null;
          transmission?: string | null;
          updated_at?: string;
          year_from?: number | null;
          year_to?: number | null;
        };
        Update: {
          chassis_code?: string | null;
          created_at?: string;
          drive_type?: string | null;
          engine_id?: string | null;
          external_ref?: string | null;
          external_source?: string | null;
          fuel_type?: string | null;
          generation_id?: string;
          id?: string;
          is_active?: boolean;
          label?: string | null;
          transmission?: string | null;
          updated_at?: string;
          year_from?: number | null;
          year_to?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'vehicle_variants_engine_id_fkey';
            columns: ['engine_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_engines';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vehicle_variants_generation_id_fkey';
            columns: ['generation_id'];
            isOneToOne: false;
            referencedRelation: 'vehicle_generations';
            referencedColumns: ['id'];
          },
        ];
      };
      vendor_bill_items: {
        Row: {
          base_quantity: number | null;
          bill_id: string;
          coa_account_id: string | null;
          created_at: string;
          description: string | null;
          description_ar: string | null;
          discount_amount: number;
          discount_percent: number;
          id: string;
          line_subtotal: number;
          line_total: number;
          linked_grn_item_id: string | null;
          product_id: string | null;
          product_unit_id: string | null;
          quantity: number;
          sort_order: number;
          tax_amount: number;
          tax_category: string;
          tax_rate: number | null;
          unit_cost: number;
          unit_factor: number | null;
          unit_id: string | null;
          unit_label: string | null;
          warehouse_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          base_quantity?: number | null;
          bill_id: string;
          coa_account_id?: string | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          linked_grn_item_id?: string | null;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          warehouse_id?: string | null;
        };
        Update: {
          base_quantity?: number | null;
          bill_id?: string;
          coa_account_id?: string | null;
          created_at?: string;
          description?: string | null;
          description_ar?: string | null;
          discount_amount?: number;
          discount_percent?: number;
          id?: string;
          line_subtotal?: number;
          line_total?: number;
          linked_grn_item_id?: string | null;
          product_id?: string | null;
          product_unit_id?: string | null;
          quantity?: number;
          sort_order?: number;
          tax_amount?: number;
          tax_category?: string;
          tax_rate?: number | null;
          unit_cost?: number;
          unit_factor?: number | null;
          unit_id?: string | null;
          unit_label?: string | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'vendor_bill_items_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_coa_account_id_fkey';
            columns: ['coa_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_linked_grn_item_id_fkey';
            columns: ['linked_grn_item_id'];
            isOneToOne: false;
            referencedRelation: 'goods_receipt_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_product_unit_id_fkey';
            columns: ['product_unit_id'];
            isOneToOne: false;
            referencedRelation: 'product_units';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_unit_id_fkey';
            columns: ['unit_id'];
            isOneToOne: false;
            referencedRelation: 'units_of_measure';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      vendor_bill_landed_costs: {
        Row: {
          amount: number;
          bill_id: string;
          company_id: string;
          contact_id: string | null;
          created_at: string;
          credit_account_id: string;
          id: string;
          label: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          amount?: number;
          bill_id: string;
          company_id: string;
          contact_id?: string | null;
          created_at?: string;
          credit_account_id: string;
          id?: string;
          label: string;
          sort_order?: number;
        };
        Update: {
          amount?: number;
          bill_id?: string;
          company_id?: string;
          contact_id?: string | null;
          created_at?: string;
          credit_account_id?: string;
          id?: string;
          label?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'vendor_bill_landed_costs_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_landed_costs_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_landed_costs_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_landed_costs_credit_account_id_fkey';
            columns: ['credit_account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
      vendor_bills: {
        Row: {
          bill_number: string;
          company_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          discount_amount: number;
          due_date: string | null;
          exchange_rate: number;
          id: string;
          is_opening: boolean;
          landed_cost_total: number;
          linked_grn_id: string | null;
          notes: string | null;
          prices_inclusive: boolean;
          project_id: string | null;
          reference: string | null;
          round_off_amount: number;
          status: string;
          subtotal: number;
          supplier_bill_number: string | null;
          supplier_id: string;
          tax_amount: number;
          total_amount: number;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          bill_number: string;
          company_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          date: string;
          discount_amount?: number;
          due_date?: string | null;
          exchange_rate?: number;
          id?: string;
          is_opening?: boolean;
          landed_cost_total?: number;
          linked_grn_id?: string | null;
          notes?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          status?: string;
          subtotal?: number;
          supplier_bill_number?: string | null;
          supplier_id: string;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          bill_number?: string;
          company_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          date?: string;
          discount_amount?: number;
          due_date?: string | null;
          exchange_rate?: number;
          id?: string;
          is_opening?: boolean;
          landed_cost_total?: number;
          linked_grn_id?: string | null;
          notes?: string | null;
          prices_inclusive?: boolean;
          project_id?: string | null;
          reference?: string | null;
          round_off_amount?: number;
          status?: string;
          subtotal?: number;
          supplier_bill_number?: string | null;
          supplier_id?: string;
          tax_amount?: number;
          total_amount?: number;
          updated_at?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'vendor_bills_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bills_linked_grn_id_fkey';
            columns: ['linked_grn_id'];
            isOneToOne: false;
            referencedRelation: 'goods_receipts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bills_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bills_supplier_id_fkey';
            columns: ['supplier_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bills_voided_by_fkey';
            columns: ['voided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      warehouses: {
        Row: {
          address: string | null;
          branch_id: string;
          city: string | null;
          code: string;
          company_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          is_default: boolean;
          name: string;
          name_ar: string | null;
          phone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          branch_id: string;
          city?: string | null;
          code: string;
          company_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          name: string;
          name_ar?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          branch_id?: string;
          city?: string | null;
          code?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          is_default?: boolean;
          name?: string;
          name_ar?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'warehouses_branch_same_company_fk';
            columns: ['company_id', 'branch_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['company_id', 'id'];
          },
          {
            foreignKeyName: 'warehouses_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      webhook_logs: {
        Row: {
          error: string | null;
          event_type: string | null;
          id: string;
          payload: NonNullable<Json>;
          processed: boolean;
          processed_at: string | null;
          provider: string;
          provider_event_id: string | null;
          received_at: string;
          signature_verified: boolean;
        };
        ComputedFields: never;
        Insert: {
          error?: string | null;
          event_type?: string | null;
          id?: string;
          payload?: NonNullable<Json>;
          processed?: boolean;
          processed_at?: string | null;
          provider: string;
          provider_event_id?: string | null;
          received_at?: string;
          signature_verified?: boolean;
        };
        Update: {
          error?: string | null;
          event_type?: string | null;
          id?: string;
          payload?: NonNullable<Json>;
          processed?: boolean;
          processed_at?: string | null;
          provider?: string;
          provider_event_id?: string | null;
          received_at?: string;
          signature_verified?: boolean;
        };
        Relationships: [];
      };
      zatca_devices: {
        Row: {
          auto_retry: boolean;
          certificate: string | null;
          certificate_expires_at: string | null;
          checks: Json | null;
          company_id: string;
          compliance_request_id: string | null;
          created_at: string;
          egs_serial: string;
          environment: string;
          id: string;
          invoice_counter: number;
          key_secret_id: string | null;
          last_attempt_at: string | null;
          last_error: string | null;
          last_invoice_hash: string;
          onboarded_at: string | null;
          onboarded_by: string | null;
          production_secret_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          auto_retry?: boolean;
          certificate?: string | null;
          certificate_expires_at?: string | null;
          checks?: Json | null;
          company_id: string;
          compliance_request_id?: string | null;
          created_at?: string;
          egs_serial?: string;
          environment?: string;
          id?: string;
          invoice_counter?: number;
          key_secret_id?: string | null;
          last_attempt_at?: string | null;
          last_error?: string | null;
          last_invoice_hash?: string;
          onboarded_at?: string | null;
          onboarded_by?: string | null;
          production_secret_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          auto_retry?: boolean;
          certificate?: string | null;
          certificate_expires_at?: string | null;
          checks?: Json | null;
          company_id?: string;
          compliance_request_id?: string | null;
          created_at?: string;
          egs_serial?: string;
          environment?: string;
          id?: string;
          invoice_counter?: number;
          key_secret_id?: string | null;
          last_attempt_at?: string | null;
          last_error?: string | null;
          last_invoice_hash?: string;
          onboarded_at?: string | null;
          onboarded_by?: string | null;
          production_secret_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'zatca_devices_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: true;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'zatca_devices_onboarded_by_fkey';
            columns: ['onboarded_by'];
            isOneToOne: false;
            referencedRelation: '_admin_accounts';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      _admin_accounts: {
        Row: {
          company_id: string | null;
          created_at: string | null;
          email: string | null;
          full_name: string | null;
          id: string;
          is_active: boolean | null;
          last_seen_at: string | null;
          provider: string | null;
          role: string | null;
          verified: boolean | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'profiles_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
      gl_active: {
        Row: {
          account_code: string;
          account_id: string;
          company_id: string;
          contact_id: string | null;
          created_at: string;
          credit: number;
          date: string;
          debit: number;
          description: string | null;
          id: string;
          journal_entry_id: string;
          project_id: string | null;
          reconciliation_id: string | null;
          related_doc_id: string | null;
          related_doc_type: string | null;
          reversal_of_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'general_ledger_account_id_fkey';
            columns: ['account_id'];
            isOneToOne: false;
            referencedRelation: 'chart_of_accounts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_contact_id_fkey';
            columns: ['contact_id'];
            isOneToOne: false;
            referencedRelation: 'contacts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_journal_entry_id_fkey';
            columns: ['journal_entry_id'];
            isOneToOne: false;
            referencedRelation: 'journal_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_project_id_fkey';
            columns: ['project_id'];
            isOneToOne: false;
            referencedRelation: 'projects';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reconciliation_id_fkey';
            columns: ['reconciliation_id'];
            isOneToOne: false;
            referencedRelation: 'bank_reconciliations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'general_ledger';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'general_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'gl_active';
            referencedColumns: ['id'];
          },
        ];
      };
      stock_active: {
        Row: {
          company_id: string;
          created_at: string;
          date: string;
          direction: number;
          id: string;
          notes: string | null;
          product_id: string;
          quantity: number;
          related_doc_id: string | null;
          related_doc_type: string | null;
          reversal_of_id: string | null;
          running_avg_cost: number | null;
          running_qty: number | null;
          total_cost: number;
          type: string;
          unit_cost: number;
          warehouse_id: string;
        };
        ComputedFields: never;
        Insert: {
          company_id?: string | null;
          created_at?: string | null;
          date?: string | null;
          direction?: number | null;
          id?: string | null;
          notes?: string | null;
          product_id?: string | null;
          quantity?: number | null;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
          running_avg_cost?: number | null;
          running_qty?: number | null;
          total_cost?: number | null;
          type?: string | null;
          unit_cost?: number | null;
          warehouse_id?: string | null;
        };
        Update: {
          company_id?: string | null;
          created_at?: string | null;
          date?: string | null;
          direction?: number | null;
          id?: string | null;
          notes?: string | null;
          product_id?: string | null;
          quantity?: number | null;
          related_doc_id?: string | null;
          related_doc_type?: string | null;
          reversal_of_id?: string | null;
          running_avg_cost?: number | null;
          running_qty?: number | null;
          total_cost?: number | null;
          type?: string | null;
          unit_cost?: number | null;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'stock_ledger_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'stock_active';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_reversal_of_id_fkey';
            columns: ['reversal_of_id'];
            isOneToOne: false;
            referencedRelation: 'stock_ledger';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'stock_ledger_warehouse_id_fkey';
            columns: ['warehouse_id'];
            isOneToOne: false;
            referencedRelation: 'warehouses';
            referencedColumns: ['id'];
          },
        ];
      };
      v_bill_line_returnable: {
        Row: {
          bill_id: string;
          product_id: string | null;
          qty_billed: number | null;
          qty_returnable: number | null;
          qty_returned: number | null;
          vendor_bill_item_id: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'vendor_bill_items_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'vendor_bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vendor_bill_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
      v_invoice_line_returnable: {
        Row: {
          invoice_id: string;
          invoice_item_id: string;
          product_id: string | null;
          qty_returnable: number | null;
          qty_returned: number | null;
          qty_sold: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'invoice_items_invoice_id_fkey';
            columns: ['invoice_id'];
            isOneToOne: false;
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invoice_items_product_id_fkey';
            columns: ['product_id'];
            isOneToOne: false;
            referencedRelation: 'products';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Functions: {
      _admin_gate: { Args: Record<PropertyKey, never>; Returns: undefined };
      _admin_mask_email: { Args: { p: string }; Returns: string };
      _amortization_installment:
        | { Args: { p_index: number; p_periods: number; p_total: number }; Returns: number }
        | {
            Args: { p_dp: number; p_index: number; p_periods: number; p_total: number };
            Returns: number;
          };
      _apply_credits: {
        Args: { p_contact_id: string; p_lines: Json; p_payment_ids: string[]; p_side: string };
        Returns: Json;
      };
      _approval_confirm: {
        Args: {
          p_req: Omit<
            Database['public']['Tables']['approval_requests']['Row'],
            Database['public']['Tables']['approval_requests']['ComputedFields']
          >;
        };
        Returns: undefined;
      };
      _approval_confirmed_states: { Args: { p_doc_type: string }; Returns: string[] };
      _approval_doc: {
        Args: { p_doc_id: string; p_doc_type: string };
        Returns: {
          amount_base: number;
          amount_doc: number;
          company_id: string;
          currency: string;
          doc_number: string;
          is_opening: boolean;
          kinds: string[];
          status: string;
        }[];
      };
      _approval_doc__dp3: {
        Args: { p_doc_id: string; p_doc_type: string };
        Returns: {
          amount_base: number;
          amount_doc: number;
          company_id: string;
          currency: string;
          doc_number: string;
          is_opening: boolean;
          kinds: string[];
          status: string;
        }[];
      };
      _approval_guard_company: { Args: Record<PropertyKey, never>; Returns: string };
      _approval_in_flight: { Args: { p_doc_id: string }; Returns: boolean };
      _approval_is_approved: { Args: { p_doc_id: string }; Returns: boolean };
      _approval_journal_draft: {
        Args: { p_args: Json; p_company: string; p_doc_id: string };
        Returns: {
          amount_base: number;
          amount_doc: number;
          company_id: string;
          currency: string;
          doc_number: string;
          is_opening: boolean;
          kinds: string[];
          status: string;
        }[];
      };
      _approval_journal_draft__dp3: {
        Args: { p_args: Json; p_company: string; p_doc_id: string };
        Returns: {
          amount_base: number;
          amount_doc: number;
          company_id: string;
          currency: string;
          doc_number: string;
          is_opening: boolean;
          kinds: string[];
          status: string;
        }[];
      };
      _approval_load: {
        Args: { p_company: string; p_request_id: string };
        Returns: {
          amount_base: number;
          amount_doc: number | null;
          assignee_employee_id: string | null;
          company_id: string;
          confirm_args: NonNullable<Json>;
          created_at: string;
          currency: string | null;
          decided_at: string | null;
          decided_by_user: string | null;
          doc_id: string;
          doc_number: string | null;
          doc_type: string;
          id: string;
          note: string | null;
          status: string;
          submitted_by_employee: string | null;
          submitted_by_user: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'approval_requests';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      _approval_payment_types: {
        Args: { p_classification: string; p_contact: string; p_type: string };
        Returns: string[];
      };
      _approval_perm: { Args: { p_doc_type: string }; Returns: string };
      _approval_post_journal: {
        Args: {
          p_req: Omit<
            Database['public']['Tables']['approval_requests']['Row'],
            Database['public']['Tables']['approval_requests']['ComputedFields']
          >;
        };
        Returns: undefined;
      };
      _approval_rule_applies: {
        Args: { p_amount: number; p_company: string; p_doc_types: string[] };
        Returns: boolean;
      };
      _approval_seed_defaults: { Args: { p_company: string }; Returns: undefined };
      _approval_step: {
        Args: {
          p_action: string;
          p_note: string;
          p_req: Omit<
            Database['public']['Tables']['approval_requests']['Row'],
            Database['public']['Tables']['approval_requests']['ComputedFields']
          >;
          p_to: string;
        };
        Returns: undefined;
      };
      _approver_limit: { Args: { p_doc_type: string; p_employee: string }; Returns: number };
      _approver_problem: { Args: { p_doc_type: string; p_employee: string }; Returns: string };
      _audit_row_payroll_sensitive: {
        Args: { p_action: string; p_entity_type: string; p_new: Json; p_old: Json };
        Returns: boolean;
      };
      _branch_allows_warehouse: { Args: { p_warehouse_id: string }; Returns: boolean };
      _branch_require_unrestricted: { Args: Record<PropertyKey, never>; Returns: undefined };
      _branch_restricted: { Args: Record<PropertyKey, never>; Returns: boolean };
      _company_read_only: { Args: { p_company: string }; Returns: boolean };
      _credit_note_line_cost: { Args: { p_item: string }; Returns: number };
      _customer_owes: {
        Args: { p_company: string; p_contact: string; p_except_invoice: string };
        Returns: number;
      };
      _doc_settled: { Args: { p_doc_id: string; p_doc_type: string }; Returns: number };
      _doc_settled_by: { Args: { p_doc_id: string; p_doc_type: string }; Returns: string };
      _dp3_patch: {
        Args: { p_count: number; p_fn: unknown; p_new: string; p_old: string };
        Returns: string;
      };
      _dp3_rebuild: { Args: { p_fn: unknown }; Returns: string };
      _dp3_rebuild_stock_trigger: { Args: Record<PropertyKey, never>; Returns: string };
      _dp3_rebuild_when: { Args: { p_fn: unknown; p_when: string }; Returns: string };
      _dp3_stale: {
        Args: Record<PropertyKey, never>;
        Returns: {
          fn: string;
          problem: string;
        }[];
      };
      _dp3_stock_trigger_src: { Args: Record<PropertyKey, never>; Returns: string };
      _dp3_strip: { Args: { p_src: string }; Returns: string };
      _dp3_transform: { Args: { p_src: string }; Returns: string };
      _dp3_twin_src: { Args: { p_src: string }; Returns: string };
      _dp3_when: { Args: { p_src: string }; Returns: string };
      _einvoice_sent: {
        Args: { p_credit_note_id: string; p_invoice_id: string };
        Returns: boolean;
      };
      _ensure_company_top: { Args: { p_company_id: string }; Returns: string };
      _exit_guard: { Args: { p_write: boolean }; Returns: string };
      _exit_items: {
        Args: { p_country: string };
        Returns: {
          grp: string;
          key: string;
          ord: number;
        }[];
      };
      _exit_leave_days: { Args: { p_employee: string; p_last_day: string }; Returns: number };
      _exit_pay_days: { Args: { p_country: string; p_type: string }; Returns: number };
      _exit_warnings: { Args: { p_exit: string; p_pay: boolean }; Returns: Json };
      _fixed_asset_monthly_charge:
        | {
            Args: {
              p_accumulated: number;
              p_cost: number;
              p_in_service: string;
              p_life_months: number;
              p_method: string;
              p_period_end: string;
              p_salvage: number;
              p_wdv_rate: number;
            };
            Returns: number;
          }
        | {
            Args: {
              p_accumulated: number;
              p_cost: number;
              p_dp: number;
              p_in_service: string;
              p_life_months: number;
              p_method: string;
              p_period_end: string;
              p_salvage: number;
              p_wdv_rate: number;
            };
            Returns: number;
          };
      _gratuity_accrual: {
        Args: {
          p: Json;
          p_basic: number;
          p_gross: number;
          p_housing: number;
          p_joining: string;
          p_on: string;
        };
        Returns: number;
      };
      _gratuity_default_params: { Args: { p_rule: string }; Returns: Json };
      _gratuity_due: {
        Args: {
          p_as_of: string;
          p_company: string;
          p_employee: string;
          p_leaving_reason?: string | null;
        };
        Returns: Json;
      };
      _gratuity_month_accrual: {
        Args: { p_basic: number; p_joining: string; p_on: string; p_rule: string };
        Returns: number;
      };
      _gratuity_params: { Args: { p_company: string }; Returns: Json };
      _gratuity_rule: { Args: { p_company: string }; Returns: string };
      _gratuity_wage: {
        Args: { p: Json; p_basic: number; p_gross: number; p_housing: number };
        Returns: number;
      };
      _gst_split: {
        Args: {
          p_company_id: string;
          p_is_export: boolean;
          p_place_of_supply: string;
          p_side: string;
          p_tax: number;
        };
        Returns: {
          account_code: string;
          account_id: string;
          amount: number;
        }[];
      };
      _hr_hidden_fields: { Args: Record<PropertyKey, never>; Returns: string[] };
      _hr_read: { Args: Record<PropertyKey, never>; Returns: boolean };
      _hr_write: { Args: Record<PropertyKey, never>; Returns: boolean };
      _leave_accrue: {
        Args: { p_employee: string; p_type: string; p_upto: string };
        Returns: undefined;
      };
      _leave_available: {
        Args: { p_employee: string; p_type: string; p_upto: string };
        Returns: number;
      };
      _leave_can_view: { Args: { p_employee: string }; Returns: boolean };
      _leave_chain: { Args: { p_employee: string }; Returns: Json };
      _leave_check: {
        Args: {
          p_employee: string;
          p_exclude: string;
          p_from: string;
          p_half: string;
          p_to: string;
          p_type: string;
        };
        Returns: number;
      };
      _leave_doc_ok: {
        Args: { p_doc_type: string; p_employee: string; p_path: string; p_request: string };
        Returns: boolean;
      };
      _leave_guard: { Args: Record<PropertyKey, never>; Returns: string };
      _leave_policy: {
        Args: { p_employee: string; p_type: string };
        Returns: {
          accrual: string;
          allow_negative: boolean;
          branch_id: string | null;
          carry_forward_expiry_months: number | null;
          carry_forward_max: number | null;
          company_id: string;
          count_holidays: boolean;
          count_weekends: boolean;
          country_code: string | null;
          created_at: string;
          department: string | null;
          document_after_days: number | null;
          employment_type: string | null;
          entitlement_days: number;
          id: string;
          is_active: boolean;
          leave_type_id: string;
          max_balance: number | null;
          min_service_months: number;
          name: string;
          needs_verification: boolean;
          negative_limit: number;
          pay_bands: Json | null;
          probation_allowed: boolean;
          service_bands: Json | null;
          source_note: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'leave_policies';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      _leave_salary_advance_in: {
        Args: { p_employee: string; p_from: string; p_to: string };
        Returns: {
          amount: number;
          days: number;
        }[];
      };
      _leave_sum: { Args: { p_employee: string; p_type: string; p_upto: string }; Returns: number };
      _leave_weekend: { Args: { p_company: string }; Returns: number[] };
      _leave_year_start: { Args: { p_company: string; p_date: string }; Returns: string };
      _legal_all_accepted: { Args: { p_user: string }; Returns: boolean };
      _legal_current_documents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          change_summary_ar: string | null;
          change_summary_en: string | null;
          created_at: string;
          doc_type: string;
          effective_at: string;
          id: string;
          published: boolean;
          requires_acceptance: boolean;
          sha256: string;
          version: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'legal_documents';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      _loan_due: { Args: { p_employee: string; p_period_end: string }; Returns: number };
      _loan_outstanding: { Args: { p_employee: string }; Returns: number };
      _manual_journal_rules: { Args: { p_data: Json }; Returns: undefined };
      _money_dp: { Args: { p_company?: string | null }; Returns: number };
      _my_employee: { Args: Record<PropertyKey, never>; Returns: string };
      _next_employee_code: { Args: { p_company_id: string }; Returns: string };
      _overtime_amount: {
        Args: {
          p_company: string;
          p_employee: string;
          p_holiday: number;
          p_normal: number;
          p_rest: number;
        };
        Returns: number;
      };
      _overtime_default_params: { Args: { p_country: string }; Returns: Json };
      _overtime_hourly: { Args: { p_company: string; p_employee: string }; Returns: number };
      _overtime_params: { Args: { p_company: string }; Returns: Json };
      _packs_on: { Args: { p_company: string }; Returns: boolean };
      _part_rules_on: { Args: { p_company_id: string }; Returns: boolean };
      _pay_fraction: {
        Args: {
          a: string;
          b: string;
          p_basis: string;
          p_branch: string;
          p_company: string;
          pe: string;
          ps: string;
        };
        Returns: number;
      };
      _pay_working_days: {
        Args: { p_branch: string; p_company: string; p_from: string; p_to: string };
        Returns: number;
      };
      _payroll_daily_rate: {
        Args: { p_company: string; p_employee: string; p_on: string };
        Returns: number;
      };
      _platform_company_storage: { Args: { p_company_id: string }; Returns: Json };
      _platform_company_tables: {
        Args: Record<PropertyKey, never>;
        Returns: Record<string, unknown>[];
      };
      _platform_require_sql_editor: { Args: Record<PropertyKey, never>; Returns: undefined };
      _product_unit_used: { Args: { p_unit: string }; Returns: boolean };
      _recompute_payment_allocation_status: { Args: { p_payment_id: string }; Returns: undefined };
      _recompute_payment_allocation_status__dp3: {
        Args: { p_payment_id: string };
        Returns: undefined;
      };
      _regression_test_query: { Args: { p_sql: string }; Returns: Json };
      _require_post: { Args: { p_rights: string[] }; Returns: undefined };
      _require_post_payment: { Args: { p_payment_id: string }; Returns: undefined };
      _sales_order_qty: {
        Args: { p_order: string };
        Returns: {
          delivered: number;
          invoiced: number;
          is_service: boolean;
          on_draft_invoice: number;
          ordered: number;
          product_id: string;
        }[];
      };
      _second_step_missing: { Args: Record<PropertyKey, never>; Returns: boolean };
      _si_item_contributions: { Args: { p_item: string }; Returns: undefined };
      _staff_role_allowed: { Args: { p_role: string }; Returns: boolean };
      _stock_issue_cost: {
        Args: { p_company: string; p_fallback: number; p_product: string; p_quantity: number };
        Returns: Record<string, unknown>;
      };
      _stock_issue_cost__dp3: {
        Args: { p_company: string; p_fallback: number; p_product: string; p_quantity: number };
        Returns: Record<string, unknown>;
      };
      _support_log: {
        Args: {
          p_action: string;
          p_actor_type: string;
          p_new: string;
          p_prev: string;
          p_ticket: string;
        };
        Returns: undefined;
      };
      _team_audit: {
        Args: { p_company: string; p_employee: string; p_new: Json; p_old: Json };
        Returns: undefined;
      };
      _team_guard: { Args: { p_manage: boolean }; Returns: string };
      _unit_allows_decimals: { Args: { p_unit: string }; Returns: boolean };
      _units_aware: { Args: Record<PropertyKey, never>; Returns: boolean };
      _user_has_perm: { Args: { p_permission: string; p_user: string }; Returns: boolean };
      _void_check: { Args: { p_date: string }; Returns: undefined };
      _void_postings: {
        Args: {
          p_company: string;
          p_doc_id: string;
          p_doc_type: string;
          p_sources: string[];
          p_text: string;
        };
        Returns: undefined;
      };
      accept_invite: { Args: Record<PropertyKey, never>; Returns: Json };
      accept_legal: {
        Args: {
          p_app_version?: string | null;
          p_items: Json;
          p_on_behalf_of_company?: boolean | null;
          p_platform?: string | null;
        };
        Returns: Json;
      };
      act_on_leave: {
        Args: {
          p_action: string;
          p_note?: string | null;
          p_request: string;
          p_to_employee?: string | null;
        };
        Returns: Json;
      };
      adjust_leave_balance: {
        Args: {
          p_date?: string | null;
          p_days: number;
          p_employee: string;
          p_kind: string;
          p_note?: string | null;
          p_type: string;
        };
        Returns: string;
      };
      admin_business_detail: { Args: { p_company: string }; Returns: Json };
      admin_businesses: {
        Args: {
          p_activities?: string[] | null;
          p_country?: string | null;
          p_dir?: string | null;
          p_filter?: string | null;
          p_from?: string | null;
          p_limit?: number | null;
          p_offset?: number | null;
          p_search?: string | null;
          p_sort?: string | null;
          p_to?: string | null;
        };
        Returns: Json;
      };
      admin_company_detail: { Args: { p_company: string }; Returns: Json };
      admin_list_companies: {
        Args: {
          p_country?: string | null;
          p_filter?: string | null;
          p_limit?: number | null;
          p_offset?: number | null;
          p_search?: string | null;
        };
        Returns: Json;
      };
      admin_list_users: {
        Args: {
          p_filter?: string | null;
          p_limit?: number | null;
          p_offset?: number | null;
          p_search?: string | null;
        };
        Returns: Json;
      };
      admin_overview: { Args: { p_days?: number | null }; Returns: Json };
      admin_overview_range: { Args: { p_from: string; p_to: string }; Returns: Json };
      admin_recent_signups: { Args: { p_since: string }; Returns: Json };
      api_current_stock: {
        Args: { p_company_id: string };
        Returns: {
          product_id: string;
          qty: number;
        }[];
      };
      api_rate_increment: { Args: { p_api_key_id: string; p_limit: number }; Returns: boolean };
      apply_advance: {
        Args: { p_amount: number; p_invoice_id: string; p_payment_id: string };
        Returns: Json;
      };
      apply_advance__dp3: {
        Args: { p_amount: number; p_invoice_id: string; p_payment_id: string };
        Returns: Json;
      };
      apply_customer_credits: {
        Args: { p_customer_id: string; p_lines: Json; p_payment_ids?: string[] | null };
        Returns: Json;
      };
      apply_vendor_advance: {
        Args: { p_amount: number; p_bill_id: string; p_payment_id: string };
        Returns: Json;
      };
      apply_vendor_advance__dp3: {
        Args: { p_amount: number; p_bill_id: string; p_payment_id: string };
        Returns: Json;
      };
      apply_vendor_credits: {
        Args: { p_lines: Json; p_payment_ids?: string[] | null; p_supplier_id: string };
        Returns: Json;
      };
      approval_config: { Args: Record<PropertyKey, never>; Returns: Json };
      approve_request: {
        Args: { p_next?: string | null; p_note?: string | null; p_request_id: string };
        Returns: Json;
      };
      assign_staff_role: {
        Args: {
          p_commission_pct?: number | null;
          p_employee_id: string;
          p_on: boolean;
          p_role: string;
        };
        Returns: Json;
      };
      auth_require: { Args: { p_permission: string }; Returns: undefined };
      bank_reconciled_before: {
        Args: { p_bank_account_id: string; p_date: string };
        Returns: number;
      };
      bounce_pdc: { Args: { p_pdc_id: string }; Returns: Json };
      build_payroll_run: { Args: { p_run_id: string }; Returns: Json };
      cancel_amortization_schedule: {
        Args: { p_reason?: string | null; p_schedule_id: string };
        Returns: Json;
      };
      cancel_approval_request: { Args: { p_request_id: string }; Returns: undefined };
      cancel_einvoice_document: {
        Args: { p_document_id: string; p_reason?: string | null };
        Returns: Json;
      };
      cancel_exit: { Args: { p_exit: string; p_reason: string }; Returns: undefined };
      cancel_leave: { Args: { p_note?: string | null; p_request: string }; Returns: undefined };
      cancel_pdc: { Args: { p_pdc_id: string }; Returns: Json };
      check_part: {
        Args: {
          p_brand_id?: string | null;
          p_exclude_id?: string | null;
          p_numbers?: string[] | null;
          p_sku?: string | null;
        };
        Returns: Json;
      };
      check_request: { Args: Record<PropertyKey, never>; Returns: undefined };
      clear_invoice_deferred_cogs: { Args: { p_invoice_id: string }; Returns: number };
      clear_pdc: {
        Args: { p_deposit_account_id?: string | null; p_pdc_id: string };
        Returns: Json;
      };
      close_fiscal_year: { Args: { p_fiscal_year: number }; Returns: Json };
      close_pos_session: {
        Args: { p_counted_cash: number; p_session_id: string; p_variance_reason?: string | null };
        Returns: Json;
      };
      close_pos_session__dp3: {
        Args: { p_counted_cash: number; p_session_id: string; p_variance_reason?: string | null };
        Returns: Json;
      };
      company_access: { Args: { p_company: string }; Returns: Json };
      company_has_api_access:
        | { Args: Record<PropertyKey, never>; Returns: boolean }
        | { Args: { p_company_id: string }; Returns: boolean };
      complete_onboarding: { Args: { p_data: Json }; Returns: Json };
      confirm_bank_transfer: { Args: { p_transfer_id: string }; Returns: Json };
      confirm_credit_note: { Args: { p_credit_note_id: string }; Returns: Json };
      confirm_credit_note__dp3: { Args: { p_credit_note_id: string }; Returns: Json };
      confirm_customer_credit_refund: { Args: { p_payment_id: string }; Returns: Json };
      confirm_customer_credit_refund__dp3: { Args: { p_payment_id: string }; Returns: Json };
      confirm_customer_refund: { Args: { p_payment_id: string }; Returns: Json };
      confirm_customer_refund__dp3: { Args: { p_payment_id: string }; Returns: Json };
      confirm_debit_note: { Args: { p_debit_note_id: string }; Returns: Json };
      confirm_debit_note__dp3: { Args: { p_debit_note_id: string }; Returns: Json };
      confirm_expense: { Args: { p_expense_id: string }; Returns: Json };
      confirm_expense__dp3: { Args: { p_expense_id: string }; Returns: Json };
      confirm_grn: { Args: { p_grn_id: string }; Returns: Json };
      confirm_grn__dp3: { Args: { p_grn_id: string }; Returns: Json };
      confirm_inventory_adjustment: { Args: { p_adjustment_id: string }; Returns: Json };
      confirm_inventory_adjustment__dp3: { Args: { p_adjustment_id: string }; Returns: Json };
      confirm_invoice: { Args: { p_invoice_id: string }; Returns: Json };
      confirm_invoice__dp3: { Args: { p_invoice_id: string }; Returns: Json };
      confirm_payment: { Args: { p_payment_id: string }; Returns: Json };
      confirm_payment__dp3: { Args: { p_payment_id: string }; Returns: Json };
      confirm_payroll_run: { Args: { p_run_id: string }; Returns: Json };
      confirm_pdc_payment: {
        Args: {
          p_bank_name: string;
          p_cheque_number: string;
          p_due_date: string;
          p_payment_id: string;
        };
        Returns: Json;
      };
      confirm_pdc_payment__dp3: {
        Args: {
          p_bank_name: string;
          p_cheque_number: string;
          p_due_date: string;
          p_payment_id: string;
        };
        Returns: Json;
      };
      confirm_pdc_vendor_payment: {
        Args: {
          p_bank_name: string;
          p_cheque_number: string;
          p_due_date: string;
          p_payment_id: string;
        };
        Returns: Json;
      };
      confirm_pdc_vendor_payment__dp3: {
        Args: {
          p_bank_name: string;
          p_cheque_number: string;
          p_due_date: string;
          p_payment_id: string;
        };
        Returns: Json;
      };
      confirm_pos_sale: {
        Args: {
          p_customer_id?: string | null;
          p_items: Json;
          p_notes?: string | null;
          p_payment_method: string;
          p_session_id: string;
        };
        Returns: Json;
      };
      confirm_pos_sale__dp3: {
        Args: {
          p_customer_id?: string | null;
          p_items: Json;
          p_notes?: string | null;
          p_payment_method: string;
          p_session_id: string;
        };
        Returns: Json;
      };
      confirm_purchase_return: { Args: { p_purchase_return_id: string }; Returns: Json };
      confirm_purchase_return__dp3: { Args: { p_purchase_return_id: string }; Returns: Json };
      confirm_sales_return: { Args: { p_sales_return_id: string }; Returns: Json };
      confirm_sales_return__dp3: { Args: { p_sales_return_id: string }; Returns: Json };
      confirm_stock_repack: { Args: { p_repack_id: string }; Returns: Json };
      confirm_stock_repack__dp3: { Args: { p_repack_id: string }; Returns: Json };
      confirm_stock_transfer: { Args: { p_transfer_id: string }; Returns: Json };
      confirm_stock_transfer__dp3: { Args: { p_transfer_id: string }; Returns: Json };
      confirm_vendor_bill: { Args: { p_bill_id: string }; Returns: Json };
      confirm_vendor_bill__dp3: { Args: { p_bill_id: string }; Returns: Json };
      confirm_vendor_credit_refund: { Args: { p_payment_id: string }; Returns: Json };
      confirm_vendor_credit_refund__dp3: { Args: { p_payment_id: string }; Returns: Json };
      confirm_vendor_payment: { Args: { p_payment_id: string }; Returns: Json };
      confirm_vendor_payment__dp3: { Args: { p_payment_id: string }; Returns: Json };
      confirm_vendor_refund: { Args: { p_payment_id: string }; Returns: Json };
      confirm_vendor_refund__dp3: { Args: { p_payment_id: string }; Returns: Json };
      create_api_key: {
        Args: { p_key_hash: string; p_key_prefix: string; p_name: string; p_scopes: string[] };
        Returns: {
          created_at: string;
          id: string;
        }[];
      };
      create_coa_with_optional_bank: { Args: { p_bank?: Json | null; p_coa: Json }; Returns: Json };
      create_pdc: {
        Args: {
          p_amount: number;
          p_bank_name?: string | null;
          p_cheque_number: string;
          p_contact_id: string;
          p_currency?: string | null;
          p_deposit_account_id?: string | null;
          p_due_date: string;
          p_is_advance?: boolean | null;
          p_issue_date: string;
          p_linked_payment_id?: string | null;
          p_notes?: string | null;
          p_type: string;
        };
        Returns: Json;
      };
      create_role: { Args: { p_name: string; p_permissions: string[] }; Returns: string };
      create_staff: {
        Args: {
          p_commission_pct?: number | null;
          p_email: string;
          p_name: string;
          p_name_ar: string;
          p_phone: string;
          p_role: string;
        };
        Returns: Json;
      };
      current_user_company_id: { Args: Record<PropertyKey, never>; Returns: string };
      current_user_role: { Args: Record<PropertyKey, never>; Returns: string };
      customer_credit_status: {
        Args: { p_contact_id: string; p_except_invoice_id?: string | null };
        Returns: Json;
      };
      decline_legal: {
        Args: { p_app_version?: string | null; p_platform?: string | null };
        Returns: Json;
      };
      delete_bank_reconciliation: { Args: { p_id: string }; Returns: undefined };
      delete_employee: { Args: { p_employee_id: string }; Returns: undefined };
      delete_employee_asset: { Args: { p_id: string }; Returns: undefined };
      delete_fixed_asset_purchase_draft: { Args: { p_purchase_id: string }; Returns: undefined };
      delete_role: { Args: { p_role_key: string }; Returns: undefined };
      deposit_pdc: { Args: { p_pdc_id: string }; Returns: Json };
      disconnect_einvoice_provider: { Args: Record<PropertyKey, never>; Returns: Json };
      dispose_fixed_asset: {
        Args: {
          p_asset_id: string;
          p_disposal_date: string;
          p_proceeds: number;
          p_proceeds_account_code: string;
        };
        Returns: Json;
      };
      dispose_fixed_asset_partial: {
        Args: {
          p_asset_id: string;
          p_disposal_date: string;
          p_proceeds: number;
          p_proceeds_account_code: string;
          p_quantity: number;
        };
        Returns: Json;
      };
      doc_approval_state: { Args: { p_doc_id: string; p_doc_type: string }; Returns: Json };
      doc_approval_steps: {
        Args: { p_doc_id: string };
        Returns: {
          action: string;
          amount_base: number;
          by_name: string;
          by_user: string;
          created_at: string;
          note: string;
          to_name: string;
        }[];
      };
      edit_invoice: { Args: { p_invoice_id: string }; Returns: Json };
      edit_invoice__dp3: { Args: { p_invoice_id: string }; Returns: Json };
      edit_opening_balance: {
        Args: { p_doc_id: string; p_kind: string; p_payload: Json; p_void_doc_type: string };
        Returns: Json;
      };
      edit_vendor_bill: { Args: { p_bill_id: string }; Returns: Json };
      einvoice_claim_send: { Args: { p_document_id: string }; Returns: Json };
      einvoice_compliance: { Args: { p_from: string; p_to: string }; Returns: Json };
      einvoice_record_inbound: {
        Args: {
          p_content_hash: string;
          p_event_id: string;
          p_kind: string;
          p_message_id: string;
          p_parsed: Json;
          p_payload: string;
          p_provider: string;
          p_receiver: string;
        };
        Returns: Json;
      };
      einvoice_record_send_result: {
        Args: {
          p_document_id: string;
          p_error?: string | null;
          p_message_id?: string | null;
          p_outcome: string;
          p_reference?: string | null;
          p_response?: Json | null;
        };
        Returns: Json;
      };
      einvoice_record_webhook: {
        Args: {
          p_error?: string | null;
          p_event_id: string;
          p_message_id: string;
          p_payload: Json;
          p_provider: string;
          p_reference?: string | null;
          p_status: string;
        };
        Returns: Json;
      };
      employee_file_ok: { Args: { p_name: string; p_write: boolean }; Returns: boolean };
      employee_history: {
        Args: { p_employee: string };
        Returns: {
          by_user: string | null;
          company_id: string;
          created_at: string;
          effective_date: string;
          employee_id: string;
          event_type: string;
          id: string;
          new_value: Json | null;
          old_value: Json | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'employee_events';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      employee_loan_balance: { Args: { p_employee: string }; Returns: number };
      ensure_default_branch: { Args: { p_company_id: string }; Returns: string };
      ensure_round_off_account: { Args: { p_company_id: string }; Returns: string };
      exit_settlement_sheet: { Args: { p_exit: string }; Returns: Json };
      exit_workspace: { Args: { p_exit: string }; Returns: Json };
      export_approval_records: { Args: Record<PropertyKey, never>; Returns: Json };
      file_tax_return: {
        Args: {
          p_boxes: Json;
          p_input_tax: number;
          p_jurisdiction: string;
          p_net_payable: number;
          p_output_tax: number;
          p_period_end: string;
          p_period_start: string;
          p_period_type: string;
          p_reconciliation: Json;
          p_reference?: string | null;
        };
        Returns: Json;
      };
      find_ar_mismatches: {
        Args: { p_as_of_date?: string | null; p_company_id: string };
        Returns: {
          aging_balance: number;
          contact_id: string;
          contact_name: string;
          difference: number;
          gl_balance: number;
        }[];
      };
      find_malformed_jes: {
        Args: { p_as_of_date?: string | null; p_company_id: string };
        Returns: {
          body_credit: number;
          body_debit: number;
          date: string;
          delta_internal: number;
          delta_vs_header: number;
          entry_number: string;
          header_credit: number;
          header_debit: number;
          je_id: string;
          problem: string;
          source_id: string;
          source_type: string;
        }[];
      };
      find_stock_mismatches: {
        Args: { p_as_of_date?: string | null; p_company_id: string };
        Returns: {
          difference: number;
          product_id: string;
          product_name: string;
          sku: string;
          stock_txn_sum: number;
          stock_value: number;
        }[];
      };
      flatten_replacement_numbers: { Args: { arr: string[] }; Returns: string };
      flush_stranded_deferred_cogs: {
        Args: { p_dry_run?: boolean | null; p_post_date?: string | null };
        Returns: Json;
      };
      flush_stranded_deferred_cogs__dp3: {
        Args: { p_dry_run?: boolean | null; p_post_date?: string | null };
        Returns: Json;
      };
      forward_request: {
        Args: { p_note?: string | null; p_request_id: string; p_to: string };
        Returns: undefined;
      };
      get_admin_dashboard: { Args: Record<PropertyKey, never>; Returns: Json };
      get_bank_recon: {
        Args: {
          p_account_id: string;
          p_company_id: string;
          p_date_from: string;
          p_date_to: string;
        };
        Returns: {
          credit: number;
          date: string;
          debit: number;
          description: string;
          je_number: string;
          running_balance: number;
          source_type: string;
        }[];
      };
      get_daily_cash_report: {
        Args: { p_company_id: string; p_date: string };
        Returns: {
          account_code: string;
          account_id: string;
          account_name: string;
          closing_balance: number;
          opening_balance: number;
          total_in: number;
          total_out: number;
        }[];
      };
      get_dashboard_cards: {
        Args: { p_company_id: string; p_from?: string | null; p_to?: string | null };
        Returns: Json;
      };
      get_invite_preview: { Args: { p_token: string }; Returns: Json };
      get_my_subscription: { Args: Record<PropertyKey, never>; Returns: Json };
      get_next_document_number: {
        Args: { p_company_id: string; p_prefix: string };
        Returns: string;
      };
      get_project_profitability: {
        Args: { p_company_id: string; p_from?: string | null; p_to?: string | null };
        Returns: {
          contact_id: string;
          contact_name: string;
          cost: number;
          end_date: string;
          estimated_cost: number;
          estimated_revenue: number;
          gl_rows: number;
          margin: number;
          name: string;
          name_ar: string;
          project_id: string;
          revenue: number;
          start_date: string;
          status: string;
        }[];
      };
      give_employee_loan: {
        Args: {
          p_amount: number;
          p_bank_account_id: string;
          p_date: string;
          p_employee: string;
          p_installment: number;
          p_kind?: string | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      gratuity_entitlement: {
        Args: { p_as_of?: string | null; p_employee: string; p_leaving_reason?: string | null };
        Returns: Json;
      };
      gratuity_estimates: {
        Args: { p_as_of?: string | null };
        Returns: {
          amount: number;
          eligible: boolean;
          employee_id: string;
          years: number;
        }[];
      };
      gratuity_rule_defaults: { Args: { p_rule?: string | null }; Returns: Json };
      has_any_write: { Args: Record<PropertyKey, never>; Returns: boolean };
      has_perm: { Args: { p_permission: string }; Returns: boolean };
      hr_employees: {
        Args: { p_id?: string | null; p_include_inactive?: boolean | null };
        Returns: {
          address: string | null;
          bank_name: string | null;
          bank_routing_code: string | null;
          basic_salary: number;
          branch_id: string | null;
          code: string | null;
          company_id: string;
          confirmation_date: string | null;
          contract_end: string | null;
          contract_start: string | null;
          created_at: string;
          date_of_birth: string | null;
          department: string | null;
          designation: string | null;
          email: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          emirates_id: string | null;
          emirates_id_expiry: string | null;
          employment_type: string | null;
          gender: string | null;
          housing_allowance: number;
          iban: string | null;
          id: string;
          include_in_payroll: boolean;
          is_active: boolean;
          is_purchaser: boolean;
          joining_date: string | null;
          labour_card_expiry: string | null;
          labour_card_no: string | null;
          leaving_reason: string | null;
          marital_status: string | null;
          mol_id: string | null;
          name: string;
          name_ar: string | null;
          nationality: string | null;
          notes: string | null;
          other_allowance: number;
          passport_expiry: string | null;
          passport_no: string | null;
          pay_method: string | null;
          phone: string | null;
          photo_path: string | null;
          probation_end: string | null;
          reports_to_id: string | null;
          social_schemes: string[];
          transport_allowance: number;
          updated_at: string;
          user_id: string | null;
          visa_expiry: string | null;
          visa_no: string | null;
          warehouse_id: string | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'employees';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      hr_save_employee: { Args: { p_fields: Json; p_id: string }; Returns: string };
      ignore_inbound_einvoice: { Args: { p_inbound_id: string; p_reason: string }; Returns: Json };
      import_employees: { Args: { p_rows: Json }; Returns: Json };
      import_vehicles: { Args: { p_rows: Json }; Returns: Json };
      install_leave_template: { Args: { p_pack: string }; Returns: Json };
      install_social_schemes: { Args: Record<PropertyKey, never>; Returns: Json };
      invite_user: { Args: { p_email: string; p_role: string }; Returns: string };
      is_company_admin_caller: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_support_operator: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_valid_role: { Args: { p_company: string; p_role: string }; Returns: boolean };
      leave_balance: {
        Args: { p_as_of?: string | null; p_employee: string; p_type: string };
        Returns: Json;
      };
      leave_calendar: {
        Args: { p_branch?: string | null; p_from: string; p_to: string };
        Returns: Json;
      };
      leave_count_days: {
        Args: {
          p_employee: string;
          p_from: string;
          p_half?: string | null;
          p_to: string;
          p_type: string;
        };
        Returns: number;
      };
      leave_inbox: { Args: Record<PropertyKey, never>; Returns: Json };
      legal_status: { Args: Record<PropertyKey, never>; Returns: Json };
      legal_write_allowed: { Args: Record<PropertyKey, never>; Returns: boolean };
      link_employee_user: {
        Args: { p_employee_id: string; p_user_id: string };
        Returns: undefined;
      };
      list_api_keys: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          expires_at: string;
          id: string;
          key_prefix: string;
          last_used_at: string;
          name: string;
          revoked_at: string;
          scopes: string[];
        }[];
      };
      list_approval_requests: {
        Args: { p_all?: boolean | null; p_limit?: number | null; p_scope: string };
        Returns: {
          amount_base: number;
          amount_doc: number;
          assignee: string;
          assignee_employee_id: string;
          can_act: boolean;
          created_at: string;
          currency: string;
          decided_at: string;
          doc_id: string;
          doc_number: string;
          doc_type: string;
          id: string;
          note: string;
          status: string;
          submitted_by: string;
        }[];
      };
      list_approvers: {
        Args: { p_doc_type: string };
        Returns: {
          code: string;
          designation: string;
          employee_id: string;
          is_default: boolean;
          max_amount: number;
          name: string;
          problem: string;
        }[];
      };
      list_staff: {
        Args: { p_include_inactive?: boolean | null; p_role: string };
        Returns: {
          code: string;
          employee_id: string;
          is_active: boolean;
          name: string;
          name_ar: string;
        }[];
      };
      list_team: {
        Args: { p_include_inactive?: boolean | null };
        Returns: {
          code: string;
          department: string;
          designation: string;
          employee_id: string;
          has_sales: boolean;
          is_active: boolean;
          is_purchaser: boolean;
          name: string;
          name_ar: string;
          reports_to_id: string;
          user_email: string;
          user_id: string;
          user_name: string;
        }[];
      };
      mark_einvoice_submitted: {
        Args: {
          p_ack_date?: string | null;
          p_ack_no?: string | null;
          p_document_id: string;
          p_irn?: string | null;
          p_qr_data?: string | null;
          p_reference?: string | null;
        };
        Returns: Json;
      };
      merge_brands: { Args: { p_dup_id: string; p_keep_id: string }; Returns: Json };
      msme_payment_report: {
        Args: { p_as_of: string; p_from: string; p_to: string };
        Returns: Json;
      };
      my_company_access: { Args: Record<PropertyKey, never>; Returns: Json };
      my_hr_context: { Args: Record<PropertyKey, never>; Returns: Json };
      my_leave: { Args: Record<PropertyKey, never>; Returns: Json };
      my_part_rules: { Args: Record<PropertyKey, never>; Returns: boolean };
      my_pending_invite: { Args: Record<PropertyKey, never>; Returns: Json };
      my_permissions: { Args: Record<PropertyKey, never>; Returns: string[] };
      next_employee_code: { Args: Record<PropertyKey, never>; Returns: string };
      open_pos_session: {
        Args: { p_notes?: string | null; p_opening_cash?: number | null; p_warehouse_id: string };
        Returns: Json;
      };
      opening_balance_3010: { Args: { p_company_id: string }; Returns: number };
      overtime_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      part_number_key: { Args: { p_number: string }; Returns: string };
      part_number_keys: { Args: { p_number: string; p_others: string[] }; Returns: string[] };
      pay_leave_salary: { Args: { p_id: string }; Returns: Json };
      pay_payroll_run: {
        Args: { p_bank_account_id: string; p_date?: string | null; p_run_id: string };
        Returns: Json;
      };
      pay_social_insurance: {
        Args: {
          p_amount: number;
          p_bank_account_id: string;
          p_date?: string | null;
          p_reference?: string | null;
          p_scheme: string;
        };
        Returns: Json;
      };
      payroll_daily_rate: { Args: { p_employee: string; p_on?: string | null }; Returns: number };
      payroll_overtime_rates: {
        Args: { p_run: string };
        Returns: {
          employee_id: string;
          hourly: number;
          rate_holiday: number;
          rate_normal: number;
          rate_rest: number;
        }[];
      };
      pending_journal: { Args: { p_doc_id: string }; Returns: Json };
      platform_close_member_account: {
        Args: { p_request_ref: string; p_user_id: string };
        Returns: Json;
      };
      platform_company_access: { Args: { p_company: string }; Returns: Json };
      platform_company_deletion_preview: { Args: { p_company_id: string }; Returns: Json };
      platform_delete_company: {
        Args: { p_company_id: string; p_confirm_name: string; p_request_ref: string };
        Returns: Json;
      };
      platform_extend_free_period: {
        Args: { p_company: string; p_reason?: string | null; p_until: string };
        Returns: Json;
      };
      platform_set_billing_exempt: {
        Args: { p_company: string; p_exempt: boolean; p_reason?: string | null };
        Returns: Json;
      };
      post_bank_opening_balance: {
        Args: {
          p_amount: number;
          p_bank_account_id: string;
          p_date: string;
          p_direction: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      post_credit_note_fee: { Args: { p_credit_note_id: string }; Returns: Json };
      post_credit_note_fee__dp3: { Args: { p_credit_note_id: string }; Returns: Json };
      post_credit_note_writeoff: { Args: { p_credit_note_id: string }; Returns: Json };
      post_credit_note_writeoff__dp3: { Args: { p_credit_note_id: string }; Returns: Json };
      post_fixed_asset_purchase: { Args: { p_purchase_id: string }; Returns: Json };
      post_gl_opening_balance: {
        Args: {
          p_account_id: string;
          p_amount: number;
          p_date: string;
          p_direction: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      post_journal_entry: { Args: { p_data: Json }; Returns: Json };
      post_journal_entry__dp3: { Args: { p_data: Json }; Returns: Json };
      post_opening_balance: {
        Args: {
          p_amount: number;
          p_contact_id: string;
          p_currency?: string | null;
          p_date: string;
          p_doc_number: string;
          p_due_date: string;
          p_notes?: string | null;
          p_type: string;
        };
        Returns: Json;
      };
      post_opening_stock: {
        Args: {
          p_date?: string | null;
          p_product_id: string;
          p_quantity: number;
          p_unit_cost: number;
          p_warehouse_id: string;
        };
        Returns: Json;
      };
      post_opening_stock__dp3: {
        Args: {
          p_date?: string | null;
          p_product_id: string;
          p_quantity: number;
          p_unit_cost: number;
          p_warehouse_id: string;
        };
        Returns: Json;
      };
      post_sales_return_fee: { Args: { p_sales_return_id: string }; Returns: Json };
      post_sales_return_fee__dp3: { Args: { p_sales_return_id: string }; Returns: Json };
      post_sales_return_writeoff: { Args: { p_sales_return_id: string }; Returns: Json };
      post_sales_return_writeoff__dp3: { Args: { p_sales_return_id: string }; Returns: Json };
      queue_einvoice_send: { Args: { p_document_id: string }; Returns: Json };
      recompute_stock_valuation: { Args: { p_company_id?: string | null }; Returns: number };
      recompute_stock_valuation__dp3: { Args: { p_company_id?: string | null }; Returns: number };
      record_credit_note_einvoice: {
        Args: {
          p_content_hash: string;
          p_credit_note_id: string;
          p_format: string;
          p_jurisdiction: string;
          p_payload: string;
        };
        Returns: Json;
      };
      record_einvoice_document: {
        Args: {
          p_content_hash: string;
          p_format: string;
          p_invoice_id: string;
          p_jurisdiction: string;
          p_payload: string;
        };
        Returns: Json;
      };
      record_inbound_einvoice: {
        Args: { p_inbound_id: string; p_vendor_bill_id?: string | null };
        Returns: Json;
      };
      record_leave: {
        Args: {
          p_employee: string;
          p_from: string;
          p_half?: string | null;
          p_reason?: string | null;
          p_to: string;
          p_type: string;
        };
        Returns: string;
      };
      record_migration: { Args: { p_name: string; p_version: string }; Returns: undefined };
      record_pack_acceptance: {
        Args: { p_doc_id: string; p_doc_type: string };
        Returns: undefined;
      };
      record_tds_deduction: {
        Args: {
          p_base_amount: number;
          p_deduction_date: string;
          p_rate: number;
          p_rate_reason?: string | null;
          p_section_code: string;
          p_vendor_bill_id: string;
        };
        Returns: Json;
      };
      reject_request: { Args: { p_reason: string; p_request_id: string }; Returns: undefined };
      remove_approval_authority: { Args: { p_id: string }; Returns: undefined };
      reopen_bank_transfer: { Args: { p_transfer_id: string }; Returns: Json };
      reopen_credit_note: { Args: { p_credit_note_id: string }; Returns: Json };
      reopen_debit_note: { Args: { p_debit_note_id: string }; Returns: Json };
      reopen_expense: { Args: { p_expense_id: string }; Returns: Json };
      reopen_fiscal_year: { Args: { p_fiscal_year: number }; Returns: Json };
      reopen_fixed_asset_purchase: { Args: { p_purchase_id: string }; Returns: Json };
      reopen_payment: { Args: { p_payment_id: string }; Returns: Json };
      reopen_purchase_return: { Args: { p_purchase_return_id: string }; Returns: undefined };
      reopen_sales_return: { Args: { p_sales_return_id: string }; Returns: Json };
      reopen_tax_return: { Args: { p_filing_id: string }; Returns: Json };
      reopen_vendor_payment: { Args: { p_payment_id: string }; Returns: Json };
      repair_flushed_cogs_subledger: { Args: { p_dry_run?: boolean | null }; Returns: Json };
      repair_flushed_cogs_subledger__dp3: { Args: { p_dry_run?: boolean | null }; Returns: Json };
      repair_vendor_bill_je: { Args: { p_je_id: string }; Returns: Json };
      repair_vendor_bill_je__dp3: { Args: { p_je_id: string }; Returns: Json };
      reserved_stock: { Args: Record<PropertyKey, never>; Returns: Json };
      reset_company_data: { Args: { p_company_id: string; p_confirmation: string }; Returns: Json };
      restore_inbound_einvoice: { Args: { p_inbound_id: string }; Returns: Json };
      resubmit_leave: {
        Args: {
          p_from: string;
          p_half?: string | null;
          p_reason?: string | null;
          p_request: string;
          p_to: string;
        };
        Returns: undefined;
      };
      reverse_credit_note_fee: {
        Args: { p_credit_note_id: string; p_reason?: string | null };
        Returns: Json;
      };
      reverse_credit_note_writeoff: {
        Args: { p_credit_note_id: string; p_reason?: string | null };
        Returns: Json;
      };
      reverse_journal_entry: {
        Args: { p_description?: string | null; p_je_id: string };
        Returns: Json;
      };
      reverse_last_amortization: { Args: { p_schedule_id: string }; Returns: Json };
      reverse_last_depreciation: { Args: { p_asset_id: string }; Returns: Json };
      reverse_sales_return_fee: {
        Args: { p_reason?: string | null; p_sales_return_id: string };
        Returns: Json;
      };
      reverse_sales_return_writeoff: {
        Args: { p_reason?: string | null; p_sales_return_id: string };
        Returns: Json;
      };
      reverse_tds_deduction: { Args: { p_deduction_id: string }; Returns: Json };
      revoke_api_key: { Args: { p_id: string }; Returns: undefined };
      revoke_invite: { Args: { p_invite_id: string }; Returns: undefined };
      run_amortization: { Args: { p_period_end: string }; Returns: Json };
      run_depreciation: { Args: { p_period_end: string }; Returns: Json };
      sales_order_progress: {
        Args: { p_order_id: string };
        Returns: {
          delivered: number;
          invoiced: number;
          is_service: boolean;
          on_draft_invoice: number;
          ordered: number;
          product_id: string;
        }[];
      };
      sales_orders_state: { Args: Record<PropertyKey, never>; Returns: Json };
      save_approval_rule: {
        Args: { p_doc_type: string; p_enabled: boolean; p_min_amount: number };
        Returns: undefined;
      };
      save_bank_reconciliation: {
        Args: {
          p_bank_account_id: string;
          p_company_id: string;
          p_gl_line_ids: string[];
          p_lock?: boolean | null;
          p_notes?: string | null;
          p_statement_closing_balance: number;
          p_statement_end_date: string;
        };
        Returns: {
          bank_account_id: string;
          company_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          line_count: number;
          locked_at: string | null;
          locked_by: string | null;
          notes: string | null;
          outstanding_amount: number;
          reconciled_book_balance: number;
          statement_closing_balance: number;
          statement_end_date: string;
          status: string;
        };
        SetofOptions: {
          from: '*';
          to: 'bank_reconciliations';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_company_configuration: {
        Args: {
          p_activity_keys: string[];
          p_enabled_modules: string[];
          p_primary_activity_key: string;
          p_taxonomy_version: string;
        };
        Returns: undefined;
      };
      save_delivery_note: {
        Args: { p_header: Json; p_id: string; p_items: Json };
        Returns: string;
      };
      save_employee_asset: {
        Args: {
          p_employee: string;
          p_fixed_asset?: string | null;
          p_id: string;
          p_issued_on?: string | null;
          p_kind: string;
          p_name: string;
          p_note?: string | null;
          p_serial?: string | null;
        };
        Returns: string;
      };
      save_expense_with_items: {
        Args: { p_header: Json; p_id: string; p_items: Json };
        Returns: string;
      };
      save_invoice_edit: {
        Args: { p_header: Json; p_invoice_id: string; p_lines: Json };
        Returns: Json;
      };
      save_sales_order: { Args: { p_header: Json; p_id: string; p_items: Json }; Returns: string };
      search_contacts: {
        Args: {
          p_company_id: string;
          p_limit?: number | null;
          p_q?: string | null;
          p_type?: string | null;
        };
        Returns: {
          credit_limit: number;
          email: string;
          id: string;
          match_rank: number;
          name: string;
          name_ar: string;
          phone: string;
          tax_id: string;
          type: string;
        }[];
      };
      search_products: {
        Args: {
          p_brand_id?: string | null;
          p_category_id?: string | null;
          p_company_id: string;
          p_include_inactive?: boolean | null;
          p_limit?: number | null;
          p_q?: string | null;
        };
        Returns: {
          barcode: string;
          brand_id: string;
          brand_name: string;
          category_id: string;
          category_name: string;
          id: string;
          is_active: boolean;
          match_rank: number;
          name: string;
          name_ar: string;
          oe_number: string;
          selling_price: number;
          sku: string;
          unit_code: string;
          unit_id: string;
        }[];
      };
      search_staff: {
        Args: { p_query: string };
        Returns: {
          code: string;
          employee_id: string;
          has_sales: boolean;
          is_active: boolean;
          is_purchaser: boolean;
          name: string;
          salesperson_id: string;
        }[];
      };
      seed_default_tax_rates: {
        Args: { p_company_id: string; p_country: string };
        Returns: undefined;
      };
      seed_default_tds_sections: { Args: { p_company_id: string }; Returns: number };
      set_approval_authority: {
        Args: { p_doc_type: string; p_employee_id: string; p_max_amount: number };
        Returns: undefined;
      };
      set_billing_provider: { Args: { p_provider: string }; Returns: string };
      set_einvoice_provider: {
        Args: {
          p_api_key?: string | null;
          p_environment?: string | null;
          p_participant_id?: string | null;
          p_provider: string;
        };
        Returns: Json;
      };
      set_emergency_leave: { Args: { p_days: number }; Returns: Json };
      set_employee_asset_status: {
        Args: {
          p_charge?: number | null;
          p_date?: string | null;
          p_id: string;
          p_note?: string | null;
          p_status: string;
          p_to_employee?: string | null;
        };
        Returns: undefined;
      };
      set_employee_manager: {
        Args: { p_employee_id: string; p_manager_id: string };
        Returns: undefined;
      };
      set_employee_salary: {
        Args: {
          p_basic: number;
          p_components?: Json | null;
          p_employee: string;
          p_from: string;
          p_housing: number;
          p_note?: string | null;
          p_other: number;
          p_transport: number;
        };
        Returns: string;
      };
      set_exit_check: { Args: { p_done: boolean; p_exit: string; p_key: string }; Returns: Json };
      set_exit_item: {
        Args: { p_exit: string; p_key: string; p_note?: string | null; p_state: string };
        Returns: undefined;
      };
      set_team_top: { Args: { p_employee_id: string }; Returns: undefined };
      set_user_active: { Args: { p_active: boolean; p_user_id: string }; Returns: undefined };
      set_user_overrides: {
        Args: { p_allow: string[]; p_deny: string[]; p_user_id: string };
        Returns: undefined;
      };
      set_user_role: { Args: { p_role: string; p_user_id: string }; Returns: undefined };
      settle_exit: {
        Args: {
          p_accept?: boolean | null;
          p_bank_account_id: string;
          p_date: string;
          p_exit: string;
          p_gratuity: number;
          p_leave_amount: number;
          p_leave_days: number;
          p_loan_ack?: boolean | null;
          p_loan_deduct?: number | null;
          p_reason?: string | null;
          p_release?: boolean | null;
        };
        Returns: Json;
      };
      settle_gratuity: {
        Args: {
          p_amount: number;
          p_bank_account_id: string;
          p_date?: string | null;
          p_deactivate?: boolean | null;
          p_employee_id: string;
          p_exit_id?: string | null;
          p_leaving_reason?: string | null;
          p_loan_ack?: boolean | null;
          p_loan_offset?: number | null;
          p_reason?: string | null;
          p_release?: boolean | null;
          p_service_end?: string | null;
        };
        Returns: Json;
      };
      show_limit: { Args: Record<PropertyKey, never>; Returns: number };
      show_trgm: { Args: { '': string }; Returns: string[] };
      social_insurance_owed: {
        Args: Record<PropertyKey, never>;
        Returns: {
          employee_share: number;
          employer_share: number;
          owed: number;
          paid: number;
          scheme_code: string;
          scheme_name: string;
        }[];
      };
      start_exit: {
        Args: {
          p_employee: string;
          p_last_day: string;
          p_notes?: string | null;
          p_notice_date: string;
          p_type: string;
        };
        Returns: string;
      };
      submit_for_approval: {
        Args: {
          p_assignee: string;
          p_confirm_args?: Json | null;
          p_doc_id: string;
          p_doc_type: string;
          p_note?: string | null;
        };
        Returns: string;
      };
      submit_leave: {
        Args: {
          p_employee: string;
          p_from: string;
          p_half?: string | null;
          p_reason?: string | null;
          p_to: string;
          p_type: string;
        };
        Returns: string;
      };
      support_add_message: { Args: { p_message: string; p_ticket_id: string }; Returns: Json };
      support_can_access_ticket: { Args: { p_ticket_id: string }; Returns: boolean };
      support_create_ticket: {
        Args: {
          p_category: string;
          p_client_request_id?: string | null;
          p_contact_preference?: string | null;
          p_description: string;
          p_module?: string | null;
          p_subject: string;
        };
        Returns: Json;
      };
      support_inbox: {
        Args: {
          p_category?: string | null;
          p_limit?: number | null;
          p_offset?: number | null;
          p_priority?: string | null;
          p_search?: string | null;
          p_status?: string | null;
        };
        Returns: {
          assigned_to: string;
          category: string;
          company_name: string;
          created_at: string;
          id: string;
          priority: string;
          requester_email: string;
          requester_name: string;
          status: string;
          subject: string;
          ticket_number: string;
          unread: boolean;
          updated_at: string;
        }[];
      };
      support_mark_read: { Args: { p_ticket_id: string }; Returns: undefined };
      support_operator_update: {
        Args: {
          p_assign?: boolean | null;
          p_assigned_to?: string | null;
          p_priority?: string | null;
          p_status?: string | null;
          p_ticket_id: string;
        };
        Returns: undefined;
      };
      support_path_ticket: { Args: { p_path: string }; Returns: string };
      support_register_attachment: {
        Args: {
          p_file_size: number;
          p_filename: string;
          p_message_id: string;
          p_mime_type: string;
          p_storage_path: string;
          p_ticket_id: string;
        };
        Returns: Json;
      };
      support_ticket_context: { Args: { p_ticket_id: string }; Returns: Json };
      support_unread_counts: { Args: Record<PropertyKey, never>; Returns: Json };
      support_user_set_status: {
        Args: { p_action: string; p_ticket_id: string };
        Returns: undefined;
      };
      tax_registration_error: {
        Args: { p_country: string; p_registered: boolean; p_tax_id: string };
        Returns: string;
      };
      update_employee_position: {
        Args: { p_department: string; p_designation: string; p_employee_id: string };
        Returns: undefined;
      };
      update_exit: {
        Args: {
          p_exit: string;
          p_last_day: string;
          p_notes?: string | null;
          p_notice_date: string;
          p_type: string;
        };
        Returns: undefined;
      };
      update_payment_draft: {
        Args: { p_allocations?: Json | null; p_payment_id: string; p_row: Json };
        Returns: {
          allocation_status: string | null;
          amount: number;
          bank_account_id: string | null;
          classification: string;
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          exchange_rate: number;
          id: string;
          is_opening: boolean;
          notes: string | null;
          payment_method_id: string | null;
          payment_number: string;
          reference: string | null;
          source_doc_id: string | null;
          source_doc_type: string | null;
          status: string;
          type: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'payments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_payment_draft__dp3: {
        Args: { p_allocations?: Json | null; p_payment_id: string; p_row: Json };
        Returns: {
          allocation_status: string | null;
          amount: number;
          bank_account_id: string | null;
          classification: string;
          company_id: string;
          contact_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          date: string;
          exchange_rate: number;
          id: string;
          is_opening: boolean;
          notes: string | null;
          payment_method_id: string | null;
          payment_number: string;
          reference: string | null;
          source_doc_id: string | null;
          source_doc_type: string | null;
          status: string;
          type: string;
          updated_at: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'payments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_role: {
        Args: { p_name: string; p_permissions: string[]; p_role_key: string };
        Returns: undefined;
      };
      update_staff_basic: {
        Args: {
          p_commission_pct?: number | null;
          p_email: string;
          p_employee_id: string;
          p_name: string;
          p_name_ar: string;
          p_phone: string;
        };
        Returns: undefined;
      };
      verify_invariants: {
        Args: { p_as_of_date?: string | null; p_company_id: string };
        Returns: Json;
      };
      void_bank_transfer: {
        Args: { p_transfer_id: string; p_void_reason?: string | null };
        Returns: Json;
      };
      void_credit_note: {
        Args: { p_credit_note_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_customer_credit_refund: {
        Args: { p_payment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_customer_refund: {
        Args: { p_payment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_debit_note: {
        Args: { p_debit_note_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_employee_loan: { Args: { p_loan: string; p_reason: string }; Returns: Json };
      void_expense: {
        Args: { p_expense_id: string; p_void_reason?: string | null };
        Returns: Json;
      };
      void_fixed_asset: { Args: { p_asset_id: string; p_reason: string }; Returns: Json };
      void_goods_receipt: { Args: { p_grn_id: string; p_reason?: string | null }; Returns: Json };
      void_inventory_adjustment: {
        Args: { p_adjustment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_invoice: { Args: { p_invoice_id: string; p_reason?: string | null }; Returns: Json };
      void_leave_salary: { Args: { p_id: string; p_reason: string }; Returns: Json };
      void_opening_balance: {
        Args: { p_doc_id: string; p_doc_type: string; p_reason?: string | null };
        Returns: Json;
      };
      void_opening_stock: { Args: { p_stock_ledger_id: string }; Returns: Json };
      void_payment: { Args: { p_payment_id: string; p_reason?: string | null }; Returns: Json };
      void_payroll_run: { Args: { p_reason: string; p_run_id: string }; Returns: Json };
      void_purchase_return: {
        Args: { p_purchase_return_id: string; p_reason?: string | null };
        Returns: undefined;
      };
      void_sales_return: {
        Args: { p_reason?: string | null; p_sales_return_id: string };
        Returns: Json;
      };
      void_social_insurance_payment: { Args: { p_id: string; p_reason: string }; Returns: Json };
      void_stock_repack: { Args: { p_reason?: string | null; p_repack_id: string }; Returns: Json };
      void_stock_transfer: {
        Args: { p_reason?: string | null; p_transfer_id: string };
        Returns: Json;
      };
      void_vendor_bill: { Args: { p_bill_id: string; p_reason?: string | null }; Returns: Json };
      void_vendor_credit_refund: {
        Args: { p_payment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      void_vendor_refund: {
        Args: { p_payment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      zatca_begin_onboarding: { Args: { p_environment: string }; Returns: Json };
      zatca_finish_onboarding: {
        Args: {
          p_certificate: string;
          p_checks: Json;
          p_company_id: string;
          p_compliance_request_id: string;
          p_environment: string;
          p_expires_at: string;
          p_private_key: string;
          p_secret: string;
          p_token: string;
          p_user: string;
        };
        Returns: undefined;
      };
      zatca_onboarding_failed: {
        Args: { p_checks: Json; p_company_id: string; p_error: string };
        Returns: undefined;
      };
      zatca_pending_documents: {
        Args: { p_limit?: number | null };
        Returns: {
          date: string;
          document_status: string;
          error_message: string;
          id: string;
          kind: string;
          number: string;
        }[];
      };
      zatca_queue_document: {
        Args: { p_credit_note_id: string; p_invoice_id: string };
        Returns: Json;
      };
      zatca_record_document: {
        Args: {
          p_company_id: string;
          p_credit_note_id: string;
          p_icv: number;
          p_invoice_hash: string;
          p_invoice_id: string;
          p_kind: string;
          p_payload: string;
          p_pih: string;
          p_qr: string;
          p_uuid: string;
        };
        Returns: string;
      };
      zatca_record_result: {
        Args: {
          p_cleared_qr: string;
          p_cleared_xml: string;
          p_document_id: string;
          p_error: string;
          p_outcome: string;
          p_response: Json;
          p_status: string;
        };
        Returns: Json;
      };
      zatca_retry_queue: {
        Args: { p_limit?: number | null };
        Returns: {
          company_id: string;
          id: string;
          kind: string;
        }[];
      };
      zatca_set_auto_retry: { Args: { p_on: boolean }; Returns: undefined };
      zatca_signing_material: { Args: { p_company_id: string }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema['Enums']
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
