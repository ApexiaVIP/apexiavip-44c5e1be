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
      booking_waypoints: {
        Row: {
          booking_reference: string
          driver_id: string
          id: string
          kind: string
          lat: number | null
          lng: number | null
          note: string
          place: string
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          booking_reference: string
          driver_id: string
          id?: string
          kind: string
          lat?: number | null
          lng?: number | null
          note?: string
          place?: string
          recorded_at?: string
        }
        Update: {
          booking_reference?: string
          driver_id?: string
          id?: string
          kind?: string
          lat?: number | null
          lng?: number | null
          note?: string
          place?: string
          recorded_at?: string
        }
        Relationships: []
      }
      bookings: {
        Row: {
          as_directed_hours: number | null
          assigned_booking_id: number | null
          assigned_reference: string | null
          bags: number | null
          booking_type: string
          booster_seats: number
          business: Json | null
          called_on_1h_at: string | null
          called_on_2h_at: string | null
          chauffeur_ack: string | null
          chauffeur_ack_at: string | null
          child_seats: number
          children: Json | null
          client_car: Json | null
          collection_at: string | null
          corporate: string | null
          created_at: string
          declined_reason: string | null
          desk_driver_id: string | null
          desk_driver_name: string | null
          driver_eta_at: string | null
          driver_id: string | null
          driver_lat: number | null
          driver_lng: number | null
          driver_mobile: string | null
          driver_moment: string | null
          driver_name: string | null
          driver_position_at: string | null
          driver_response: string | null
          driver_response_at: string | null
          driver_response_by: string | null
          driver_response_note: string | null
          driver_status: string | null
          driver_status_at: string | null
          dropoff: Json | null
          email: string
          id: string
          job_report_sent_at: string | null
          journey_type: string
          name: string
          notes: string | null
          notified_status: string | null
          passengers: number | null
          payer: string | null
          phone: string
          pickup: Json | null
          reference: string | null
          return_of: string | null
          status: string
          status_checked_at: string | null
          stops: Json | null
          subject_to_availability: boolean
          travel_date: string
          user_id: string | null
          vehicle: string
          vehicle_registration: string | null
          via: Json | null
        }
        ComputedFields: never
        Insert: {
          as_directed_hours?: number | null
          assigned_booking_id?: number | null
          assigned_reference?: string | null
          bags?: number | null
          booking_type?: string
          booster_seats?: number
          business?: Json | null
          called_on_1h_at?: string | null
          called_on_2h_at?: string | null
          chauffeur_ack?: string | null
          chauffeur_ack_at?: string | null
          child_seats?: number
          children?: Json | null
          client_car?: Json | null
          collection_at?: string | null
          corporate?: string | null
          created_at?: string
          declined_reason?: string | null
          desk_driver_id?: string | null
          desk_driver_name?: string | null
          driver_eta_at?: string | null
          driver_id?: string | null
          driver_lat?: number | null
          driver_lng?: number | null
          driver_mobile?: string | null
          driver_moment?: string | null
          driver_name?: string | null
          driver_position_at?: string | null
          driver_response?: string | null
          driver_response_at?: string | null
          driver_response_by?: string | null
          driver_response_note?: string | null
          driver_status?: string | null
          driver_status_at?: string | null
          dropoff?: Json | null
          email: string
          id?: string
          job_report_sent_at?: string | null
          journey_type?: string
          name: string
          notes?: string | null
          notified_status?: string | null
          passengers?: number | null
          payer?: string | null
          phone: string
          pickup?: Json | null
          reference?: string | null
          return_of?: string | null
          status?: string
          status_checked_at?: string | null
          stops?: Json | null
          subject_to_availability?: boolean
          travel_date: string
          user_id?: string | null
          vehicle: string
          vehicle_registration?: string | null
          via?: Json | null
        }
        Update: {
          as_directed_hours?: number | null
          assigned_booking_id?: number | null
          assigned_reference?: string | null
          bags?: number | null
          booking_type?: string
          booster_seats?: number
          business?: Json | null
          called_on_1h_at?: string | null
          called_on_2h_at?: string | null
          chauffeur_ack?: string | null
          chauffeur_ack_at?: string | null
          child_seats?: number
          children?: Json | null
          client_car?: Json | null
          collection_at?: string | null
          corporate?: string | null
          created_at?: string
          declined_reason?: string | null
          desk_driver_id?: string | null
          desk_driver_name?: string | null
          driver_eta_at?: string | null
          driver_id?: string | null
          driver_lat?: number | null
          driver_lng?: number | null
          driver_mobile?: string | null
          driver_moment?: string | null
          driver_name?: string | null
          driver_position_at?: string | null
          driver_response?: string | null
          driver_response_at?: string | null
          driver_response_by?: string | null
          driver_response_note?: string | null
          driver_status?: string | null
          driver_status_at?: string | null
          dropoff?: Json | null
          email?: string
          id?: string
          job_report_sent_at?: string | null
          journey_type?: string
          name?: string
          notes?: string | null
          notified_status?: string | null
          passengers?: number | null
          payer?: string | null
          phone?: string
          pickup?: Json | null
          reference?: string | null
          return_of?: string | null
          status?: string
          status_checked_at?: string | null
          stops?: Json | null
          subject_to_availability?: boolean
          travel_date?: string
          user_id?: string | null
          vehicle?: string
          vehicle_registration?: string | null
          via?: Json | null
        }
        Relationships: []
      }
      bookings_backup_20260818: {
        Row: {
          as_directed_hours: number | null
          assigned_booking_id: number | null
          assigned_reference: string | null
          bags: number | null
          collection_at: string | null
          corporate: string | null
          created_at: string | null
          dropoff: Json | null
          email: string | null
          id: string | null
          journey_type: string | null
          name: string | null
          passengers: number | null
          phone: string | null
          pickup: Json | null
          reference: string | null
          status: string | null
          status_checked_at: string | null
          stops: Json | null
          travel_date: string | null
          user_id: string | null
          vehicle: string | null
          via: Json | null
        }
        ComputedFields: never
        Insert: {
          as_directed_hours?: number | null
          assigned_booking_id?: number | null
          assigned_reference?: string | null
          bags?: number | null
          collection_at?: string | null
          corporate?: string | null
          created_at?: string | null
          dropoff?: Json | null
          email?: string | null
          id?: string | null
          journey_type?: string | null
          name?: string | null
          passengers?: number | null
          phone?: string | null
          pickup?: Json | null
          reference?: string | null
          status?: string | null
          status_checked_at?: string | null
          stops?: Json | null
          travel_date?: string | null
          user_id?: string | null
          vehicle?: string | null
          via?: Json | null
        }
        Update: {
          as_directed_hours?: number | null
          assigned_booking_id?: number | null
          assigned_reference?: string | null
          bags?: number | null
          collection_at?: string | null
          corporate?: string | null
          created_at?: string | null
          dropoff?: Json | null
          email?: string | null
          id?: string | null
          journey_type?: string | null
          name?: string | null
          passengers?: number | null
          phone?: string | null
          pickup?: Json | null
          reference?: string | null
          status?: string | null
          status_checked_at?: string | null
          stops?: Json | null
          travel_date?: string | null
          user_id?: string | null
          vehicle?: string | null
          via?: Json | null
        }
        Relationships: []
      }
      corporate_addresses: {
        Row: {
          address: string
          corporate: string
          created_at: string
          grey_tarmac: boolean
          id: string
          label: string
          passenger_id: string | null
        }
        ComputedFields: never
        Insert: {
          address: string
          corporate: string
          created_at?: string
          grey_tarmac?: boolean
          id?: string
          label: string
          passenger_id?: string | null
        }
        Update: {
          address?: string
          corporate?: string
          created_at?: string
          grey_tarmac?: boolean
          id?: string
          label?: string
          passenger_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "corporate_addresses_passenger_id_fkey"
            columns: ["passenger_id"]
            isOneToOne: false
            referencedRelation: "corporate_passengers"
            referencedColumns: ["id"]
          },
        ]
      }
      corporate_passengers: {
        Row: {
          active: boolean
          added_at: string | null
          added_by: string | null
          corporate: string
          created_at: string
          email: string
          grp: string
          id: string
          is_group: boolean
          member_user_id: string | null
          name: string
          notify_email: boolean
          notify_sms: boolean
          notify_target: string
          phone: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          added_at?: string | null
          added_by?: string | null
          corporate: string
          created_at?: string
          email?: string
          grp: string
          id?: string
          is_group?: boolean
          member_user_id?: string | null
          name: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_target?: string
          phone?: string
          sort?: number
        }
        Update: {
          active?: boolean
          added_at?: string | null
          added_by?: string | null
          corporate?: string
          created_at?: string
          email?: string
          grp?: string
          id?: string
          is_group?: boolean
          member_user_id?: string | null
          name?: string
          notify_email?: boolean
          notify_sms?: boolean
          notify_target?: string
          phone?: string
          sort?: number
        }
        Relationships: []
      }
      driver_shifts: {
        Row: {
          created_at: string
          driver_id: string
          ended_at: string | null
          id: string
          started_at: string
          up_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          driver_id: string
          ended_at?: string | null
          id?: string
          started_at?: string
          up_at?: string | null
        }
        Update: {
          created_at?: string
          driver_id?: string
          ended_at?: string | null
          id?: string
          started_at?: string
          up_at?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      fixture_changes: {
        Row: {
          corporate: string
          detected_at: string
          field: string
          fixture_id: string
          id: string
          new_value: string
          old_value: string
        }
        ComputedFields: never
        Insert: {
          corporate: string
          detected_at?: string
          field: string
          fixture_id: string
          id?: string
          new_value?: string
          old_value?: string
        }
        Update: {
          corporate?: string
          detected_at?: string
          field?: string
          fixture_id?: string
          id?: string
          new_value?: string
          old_value?: string
        }
        Relationships: [
          {
            foreignKeyName: "fixture_changes_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "fixtures"
            referencedColumns: ["id"]
          },
        ]
      }
      fixtures: {
        Row: {
          away_team: string
          club: string
          competition: string
          corporate: string
          created_at: string
          home_team: string
          id: string
          is_home: boolean
          kickoff_utc: string
          last_synced_at: string
          match_number: number
          opponent: string
          round_number: number | null
          season: string
          venue: string
        }
        ComputedFields: never
        Insert: {
          away_team: string
          club: string
          competition?: string
          corporate: string
          created_at?: string
          home_team: string
          id?: string
          is_home: boolean
          kickoff_utc: string
          last_synced_at?: string
          match_number: number
          opponent: string
          round_number?: number | null
          season: string
          venue?: string
        }
        Update: {
          away_team?: string
          club?: string
          competition?: string
          corporate?: string
          created_at?: string
          home_team?: string
          id?: string
          is_home?: boolean
          kickoff_utc?: string
          last_synced_at?: string
          match_number?: number
          opponent?: string
          round_number?: number | null
          season?: string
          venue?: string
        }
        Relationships: []
      }
      job_heartbeats: {
        Row: {
          detail: Json | null
          job: string
          last_success_at: string
        }
        ComputedFields: never
        Insert: {
          detail?: Json | null
          job: string
          last_success_at?: string
        }
        Update: {
          detail?: Json | null
          job?: string
          last_success_at?: string
        }
        Relationships: []
      }
      membership_applications: {
        Row: {
          address_line1: string
          address_line2: string
          country: string
          created_at: string
          email: string
          full_name: string
          handled_at: string | null
          handled_by: string | null
          heard_from: string
          id: string
          message: string
          notes: string | null
          phone: string
          postcode: string
          status: string
          town: string
        }
        ComputedFields: never
        Insert: {
          address_line1?: string
          address_line2?: string
          country?: string
          created_at?: string
          email: string
          full_name: string
          handled_at?: string | null
          handled_by?: string | null
          heard_from?: string
          id?: string
          message?: string
          notes?: string | null
          phone: string
          postcode?: string
          status?: string
          town?: string
        }
        Update: {
          address_line1?: string
          address_line2?: string
          country?: string
          created_at?: string
          email?: string
          full_name?: string
          handled_at?: string | null
          handled_by?: string | null
          heard_from?: string
          id?: string
          message?: string
          notes?: string | null
          phone?: string
          postcode?: string
          status?: string
          town?: string
        }
        Relationships: []
      }
      mfa_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      mfa_sessions: {
        Row: {
          id: string
          session_id: string
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          session_id: string
          user_id: string
          verified_at?: string
        }
        Update: {
          id?: string
          session_id?: string
          user_id?: string
          verified_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          address_line1: string
          address_line2: string
          app_last_seen_at: string | null
          app_nudged_at: string | null
          app_platform: string | null
          avatar_url: string
          business_defaults: Json | null
          contracted_hours_monthly: number | null
          corporate: string | null
          corporate_groups: string[] | null
          country: string
          created_at: string
          email: string
          full_name: string
          id: string
          invited_by: string | null
          is_driver: boolean
          phone: string
          postcode: string
          primary_member_id: string | null
          profile_completed: boolean
          status: string
          town: string
        }
        ComputedFields: never
        Insert: {
          address_line1?: string
          address_line2?: string
          app_last_seen_at?: string | null
          app_nudged_at?: string | null
          app_platform?: string | null
          avatar_url?: string
          business_defaults?: Json | null
          contracted_hours_monthly?: number | null
          corporate?: string | null
          corporate_groups?: string[] | null
          country?: string
          created_at?: string
          email?: string
          full_name?: string
          id: string
          invited_by?: string | null
          is_driver?: boolean
          phone?: string
          postcode?: string
          primary_member_id?: string | null
          profile_completed?: boolean
          status?: string
          town?: string
        }
        Update: {
          address_line1?: string
          address_line2?: string
          app_last_seen_at?: string | null
          app_nudged_at?: string | null
          app_platform?: string | null
          avatar_url?: string
          business_defaults?: Json | null
          contracted_hours_monthly?: number | null
          corporate?: string | null
          corporate_groups?: string[] | null
          country?: string
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          invited_by?: string | null
          is_driver?: boolean
          phone?: string
          postcode?: string
          primary_member_id?: string | null
          profile_completed?: boolean
          status?: string
          town?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_primary_member_id_fkey"
            columns: ["primary_member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          device: string | null
          endpoint: string
          last_used_at: string | null
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          device?: string | null
          endpoint: string
          last_used_at?: string | null
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          device?: string | null
          endpoint?: string
          last_used_at?: string | null
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          ip_address: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          ip_address: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          ip_address?: string
        }
        Relationships: []
      }
      saved_addresses: {
        Row: {
          country: string
          created_at: string
          id: string
          is_home: boolean
          is_work: boolean
          label: string
          line1: string
          line2: string
          member_id: string
          postcode: string
          town: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country?: string
          created_at?: string
          id?: string
          is_home?: boolean
          is_work?: boolean
          label: string
          line1?: string
          line2?: string
          member_id: string
          postcode?: string
          town?: string
          updated_at?: string
        }
        Update: {
          country?: string
          created_at?: string
          id?: string
          is_home?: boolean
          is_work?: boolean
          label?: string
          line1?: string
          line2?: string
          member_id?: string
          postcode?: string
          town?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_addresses_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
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
      timesheet_runs: {
        Row: {
          day: string
          kind: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          kind: string
          sent_at?: string
        }
        Update: {
          day?: string
          kind?: string
          sent_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      desk_group_allowed: {
        Args: { _grp: string; _user_id: string }
        Returns: boolean
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_family_member_of: {
        Args: { _member: string; _primary: string }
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
      app_role: "admin" | "member"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      app_role: ["admin", "member"],
    },
  },
} as const
