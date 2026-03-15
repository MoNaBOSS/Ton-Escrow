export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      admin_settings: {
        Row: {
          announcement_active: boolean
          announcement_text: string | null
          goodies_environment: string
          id: string
          maintenance_mode: boolean
          network_mode: string
          platform_fees_enabled: boolean
          pro_base_price_usd: number
          pro_discounted_price_usd: number
          pro_yearly_price_usd: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          announcement_active?: boolean
          announcement_text?: string | null
          goodies_environment?: string
          id?: string
          maintenance_mode?: boolean
          network_mode?: string
          platform_fees_enabled?: boolean
          pro_base_price_usd?: number
          pro_discounted_price_usd?: number
          pro_yearly_price_usd?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          announcement_active?: boolean
          announcement_text?: string | null
          goodies_environment?: string
          id?: string
          maintenance_mode?: boolean
          network_mode?: string
          platform_fees_enabled?: boolean
          pro_base_price_usd?: number
          pro_discounted_price_usd?: number
          pro_yearly_price_usd?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      cached_assets: {
        Row: {
          asset_address: string | null
          asset_image_url: string | null
          asset_metadata: Json | null
          asset_name: string | null
          asset_symbol: string | null
          asset_type: string
          balance: number | null
          id: string
          last_synced_at: string
          wallet_id: string
        }
        Insert: {
          asset_address?: string | null
          asset_image_url?: string | null
          asset_metadata?: Json | null
          asset_name?: string | null
          asset_symbol?: string | null
          asset_type: string
          balance?: number | null
          id?: string
          last_synced_at?: string
          wallet_id: string
        }
        Update: {
          asset_address?: string | null
          asset_image_url?: string | null
          asset_metadata?: Json | null
          asset_name?: string | null
          asset_symbol?: string | null
          asset_type?: string
          balance?: number | null
          id?: string
          last_synced_at?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cached_assets_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_floor_prices: {
        Row: {
          collection_address: string
          collection_name: string | null
          floor_price_ton: number
          id: string
          network_mode: string
          recorded_at: string
          user_id: string
        }
        Insert: {
          collection_address: string
          collection_name?: string | null
          floor_price_ton?: number
          id?: string
          network_mode?: string
          recorded_at?: string
          user_id: string
        }
        Update: {
          collection_address?: string
          collection_name?: string | null
          floor_price_ton?: number
          id?: string
          network_mode?: string
          recorded_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      email_verification_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          user_id: string
          verified_at: string | null
        }
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      escrow_offers: {
        Row: {
          asking_price_ton: number
          buyer_wallet_address: string | null
          completed_at: string | null
          created_at: string
          creator_wallet_address: string
          expiration_timestamp: string
          factory_nonce: number | null
          fee_ton: number | null
          id: string
          metadata: Json | null
          nft_addresses: string[]
          nft_images: string[] | null
          nft_names: string[] | null
          offer_address: string
          offer_code: string
          receiver_user_id: string | null
          receiver_wallet_address: string | null
          status: string
          transaction_hash: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          asking_price_ton: number
          buyer_wallet_address?: string | null
          completed_at?: string | null
          created_at?: string
          creator_wallet_address: string
          expiration_timestamp: string
          factory_nonce?: number | null
          fee_ton?: number | null
          id?: string
          metadata?: Json | null
          nft_addresses?: string[]
          nft_images?: string[] | null
          nft_names?: string[] | null
          offer_address: string
          offer_code: string
          receiver_user_id?: string | null
          receiver_wallet_address?: string | null
          status?: string
          transaction_hash?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          asking_price_ton?: number
          buyer_wallet_address?: string | null
          completed_at?: string | null
          created_at?: string
          creator_wallet_address?: string
          expiration_timestamp?: string
          factory_nonce?: number | null
          fee_ton?: number | null
          id?: string
          metadata?: Json | null
          nft_addresses?: string[]
          nft_images?: string[] | null
          nft_names?: string[] | null
          offer_address?: string
          offer_code?: string
          receiver_user_id?: string | null
          receiver_wallet_address?: string | null
          status?: string
          transaction_hash?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      global_floor_price_history: {
        Row: {
          collection_address: string
          collection_name: string | null
          created_at: string
          floor_price_ton: number
          id: string
          recorded_date: string
        }
        Insert: {
          collection_address: string
          collection_name?: string | null
          created_at?: string
          floor_price_ton?: number
          id?: string
          recorded_date?: string
        }
        Update: {
          collection_address?: string
          collection_name?: string | null
          created_at?: string
          floor_price_ton?: number
          id?: string
          recorded_date?: string
        }
        Relationships: []
      }
      global_floor_prices: {
        Row: {
          collection_address: string
          collection_name: string | null
          floor_price_ton: number
          holders_count: number | null
          id: string
          items_count: number | null
          marketplace_name: string | null
          previous_floor_price_ton: number | null
          total_volume_sold_ton: number | null
          updated_at: string
        }
        Insert: {
          collection_address: string
          collection_name?: string | null
          floor_price_ton?: number
          holders_count?: number | null
          id?: string
          items_count?: number | null
          marketplace_name?: string | null
          previous_floor_price_ton?: number | null
          total_volume_sold_ton?: number | null
          updated_at?: string
        }
        Update: {
          collection_address?: string
          collection_name?: string | null
          floor_price_ton?: number
          holders_count?: number | null
          id?: string
          items_count?: number | null
          marketplace_name?: string | null
          previous_floor_price_ton?: number | null
          total_volume_sold_ton?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      goodies_action_queue: {
        Row: {
          action_params: Json
          action_type: string
          completed_at: string | null
          created_at: string
          display_order: number
          error_message: string | null
          estimated_duration_seconds: number | null
          id: string
          result: Json | null
          retry_count: number
          started_at: string | null
          status: string
          telegram_account_id: string
          user_id: string
        }
        Insert: {
          action_params?: Json
          action_type: string
          completed_at?: string | null
          created_at?: string
          display_order?: number
          error_message?: string | null
          estimated_duration_seconds?: number | null
          id?: string
          result?: Json | null
          retry_count?: number
          started_at?: string | null
          status?: string
          telegram_account_id: string
          user_id: string
        }
        Update: {
          action_params?: Json
          action_type?: string
          completed_at?: string | null
          created_at?: string
          display_order?: number
          error_message?: string | null
          estimated_duration_seconds?: number | null
          id?: string
          result?: Json | null
          retry_count?: number
          started_at?: string | null
          status?: string
          telegram_account_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goodies_action_queue_telegram_account_id_fkey"
            columns: ["telegram_account_id"]
            isOneToOne: false
            referencedRelation: "telegram_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      goodies_oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          is_tma: boolean
          redirect_uri: string | null
          state: string
          telegram_account_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          is_tma?: boolean
          redirect_uri?: string | null
          state: string
          telegram_account_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          is_tma?: boolean
          redirect_uri?: string | null
          state?: string
          telegram_account_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goodies_oauth_states_telegram_account_id_fkey"
            columns: ["telegram_account_id"]
            isOneToOne: false
            referencedRelation: "telegram_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_tasks: {
        Row: {
          completed_at: string
          id: string
          reward_granted: number
          task_type: string
          user_id: string
        }
        Insert: {
          completed_at?: string
          id?: string
          reward_granted?: number
          task_type: string
          user_id: string
        }
        Update: {
          completed_at?: string
          id?: string
          reward_granted?: number
          task_type?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email_verified: boolean
          escrow_key: string
          first_pro_discount_used: boolean
          has_teddie_ultimate: boolean
          id: string
          last_payment_wallet: string | null
          lifetime_pro: boolean
          lifetime_zero_fees: boolean
          referral_code_used: string | null
          renewal_reminder_sent: boolean
          service_fee_credit_ton: number
          subscription_cancelled: boolean
          subscription_expires_at: string | null
          subscription_tier: string
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email_verified?: boolean
          escrow_key: string
          first_pro_discount_used?: boolean
          has_teddie_ultimate?: boolean
          id?: string
          last_payment_wallet?: string | null
          lifetime_pro?: boolean
          lifetime_zero_fees?: boolean
          referral_code_used?: string | null
          renewal_reminder_sent?: boolean
          service_fee_credit_ton?: number
          subscription_cancelled?: boolean
          subscription_expires_at?: string | null
          subscription_tier?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email_verified?: boolean
          escrow_key?: string
          first_pro_discount_used?: boolean
          has_teddie_ultimate?: boolean
          id?: string
          last_payment_wallet?: string | null
          lifetime_pro?: boolean
          lifetime_zero_fees?: boolean
          referral_code_used?: string | null
          renewal_reminder_sent?: boolean
          service_fee_credit_ton?: number
          subscription_cancelled?: boolean
          subscription_expires_at?: string | null
          subscription_tier?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          code: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          code: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      referral_rewards: {
        Row: {
          amount: number
          created_at: string
          id: string
          referral_id: string | null
          reward_type: string
          user_id: string
        }
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          referral_id?: string | null
          reward_type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          referral_id?: string | null
          reward_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_rewards_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          created_at: string
          first_pro_purchase_at: string | null
          id: string
          referral_code_id: string
          referred_purchased_pro: boolean
          referred_user_id: string
          referrer_user_id: string
        }
        Insert: {
          created_at?: string
          first_pro_purchase_at?: string | null
          id?: string
          referral_code_id: string
          referred_purchased_pro?: boolean
          referred_user_id: string
          referrer_user_id: string
        }
        Update: {
          created_at?: string
          first_pro_purchase_at?: string | null
          id?: string
          referral_code_id?: string
          referred_purchased_pro?: boolean
          referred_user_id?: string
          referrer_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referral_code_id_fkey"
            columns: ["referral_code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_payments: {
        Row: {
          amount_token: number
          amount_usd: number
          confirmed_at: string | null
          created_at: string
          id: string
          payment_token: string
          status: string
          subscription_days: number
          transaction_hash: string | null
          transaction_id: string
          user_id: string
          wallet_address: string
        }
        Insert: {
          amount_token: number
          amount_usd?: number
          confirmed_at?: string | null
          created_at?: string
          id?: string
          payment_token?: string
          status?: string
          subscription_days?: number
          transaction_hash?: string | null
          transaction_id: string
          user_id: string
          wallet_address: string
        }
        Update: {
          amount_token?: number
          amount_usd?: number
          confirmed_at?: string | null
          created_at?: string
          id?: string
          payment_token?: string
          status?: string
          subscription_days?: number
          transaction_hash?: string | null
          transaction_id?: string
          user_id?: string
          wallet_address?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      telegram_accounts: {
        Row: {
          display_order: number
          goodies_access_token: string | null
          goodies_refresh_token: string | null
          goodies_token_expires_at: string | null
          id: string
          is_primary: boolean
          linked_at: string
          telegram_first_name: string | null
          telegram_id: string
          telegram_photo_url: string | null
          telegram_username: string | null
          user_id: string
        }
        Insert: {
          display_order?: number
          goodies_access_token?: string | null
          goodies_refresh_token?: string | null
          goodies_token_expires_at?: string | null
          id?: string
          is_primary?: boolean
          linked_at?: string
          telegram_first_name?: string | null
          telegram_id: string
          telegram_photo_url?: string | null
          telegram_username?: string | null
          user_id: string
        }
        Update: {
          display_order?: number
          goodies_access_token?: string | null
          goodies_refresh_token?: string | null
          goodies_token_expires_at?: string | null
          id?: string
          is_primary?: boolean
          linked_at?: string
          telegram_first_name?: string | null
          telegram_id?: string
          telegram_photo_url?: string | null
          telegram_username?: string | null
          user_id?: string
        }
        Relationships: []
      }
      telegram_link_requests: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          status: string
          telegram_first_name: string | null
          telegram_id: string | null
          telegram_photo_url: string | null
          telegram_username: string | null
          token: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          status?: string
          telegram_first_name?: string | null
          telegram_id?: string | null
          telegram_photo_url?: string | null
          telegram_username?: string | null
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          status?: string
          telegram_first_name?: string | null
          telegram_id?: string | null
          telegram_photo_url?: string | null
          telegram_username?: string | null
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      transaction_history: {
        Row: {
          amount_ton: number | null
          created_at: string
          from_address: string
          gas_fee_ton: number
          id: string
          metadata: Json | null
          nft_count: number | null
          service_fee_ton: number
          status: string
          telegram_account_id: string | null
          to_address: string
          transaction_boc: string | null
          transaction_type: string
          user_id: string
          wallet_id: string | null
        }
        Insert: {
          amount_ton?: number | null
          created_at?: string
          from_address: string
          gas_fee_ton?: number
          id?: string
          metadata?: Json | null
          nft_count?: number | null
          service_fee_ton?: number
          status?: string
          telegram_account_id?: string | null
          to_address: string
          transaction_boc?: string | null
          transaction_type: string
          user_id: string
          wallet_id?: string | null
        }
        Update: {
          amount_ton?: number | null
          created_at?: string
          from_address?: string
          gas_fee_ton?: number
          id?: string
          metadata?: Json | null
          nft_count?: number | null
          service_fee_ton?: number
          status?: string
          telegram_account_id?: string | null
          to_address?: string
          transaction_boc?: string | null
          transaction_type?: string
          user_id?: string
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transaction_history_telegram_account_id_fkey"
            columns: ["telegram_account_id"]
            isOneToOne: false
            referencedRelation: "telegram_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_history_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_security_settings: {
        Row: {
          created_at: string
          id: string
          passkey_enabled: boolean
          passkey_hash: string | null
          two_factor_enabled: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          passkey_enabled?: boolean
          passkey_hash?: string | null
          two_factor_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          passkey_enabled?: boolean
          passkey_hash?: string | null
          two_factor_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_balance_history: {
        Row: {
          balance_ton: number
          id: string
          network_mode: string
          recorded_at: string
          telegram_account_id: string | null
          user_id: string
          wallet_id: string | null
        }
        Insert: {
          balance_ton?: number
          id?: string
          network_mode?: string
          recorded_at?: string
          telegram_account_id?: string | null
          user_id: string
          wallet_id?: string | null
        }
        Update: {
          balance_ton?: number
          id?: string
          network_mode?: string
          recorded_at?: string
          telegram_account_id?: string | null
          user_id?: string
          wallet_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wallet_balance_history_telegram_account_id_fkey"
            columns: ["telegram_account_id"]
            isOneToOne: false
            referencedRelation: "telegram_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_balance_history_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      wallets: {
        Row: {
          chain: string
          connected_at: string
          connection_type: string
          display_order: number
          id: string
          is_active: boolean
          is_favourite: boolean
          is_primary: boolean
          user_id: string
          wallet_address: string
          wallet_name: string | null
        }
        Insert: {
          chain?: string
          connected_at?: string
          connection_type?: string
          display_order?: number
          id?: string
          is_active?: boolean
          is_favourite?: boolean
          is_primary?: boolean
          user_id: string
          wallet_address: string
          wallet_name?: string | null
        }
        Update: {
          chain?: string
          connected_at?: string
          connection_type?: string
          display_order?: number
          id?: string
          is_active?: boolean
          is_favourite?: boolean
          is_primary?: boolean
          user_id?: string
          wallet_address?: string
          wallet_name?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      user_security_settings_safe: {
        Row: {
          created_at: string | null
          id: string | null
          passkey_enabled: boolean | null
          two_factor_enabled: boolean | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string | null
          passkey_enabled?: boolean | null
          two_factor_enabled?: boolean | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string | null
          passkey_enabled?: boolean | null
          two_factor_enabled?: boolean | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      generate_escrow_key: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
