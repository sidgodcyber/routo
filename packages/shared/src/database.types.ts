
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "alert_contacts": {
                  Row: {
                    "backup_name": string | null,"backup_phone": string | null,"id": boolean,"oncall_name": string | null,"oncall_phone": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "backup_name"?: string | null,"backup_phone"?: string | null,"id"?: boolean,"oncall_name"?: string | null,"oncall_phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "backup_name"?: string | null,"backup_phone"?: string | null,"id"?: boolean,"oncall_name"?: string | null,"oncall_phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "alert_contacts_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"entity": string,"entity_id": string | null,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity": string,"entity_id"?: string | null,"id"?: never
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string,"entity_id"?: string | null,"id"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"booking_legs": {
                  Row: {
                    "booking_id": string,"commission_paise": number,"created_at": string,"driver_net_paise": number,"drop_stop_id": string,"fare_paise": number,"gst_paise": number,"id": string,"pickup_stop_id": string,"seq": number,"total_paise": number,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"commission_paise": number,"created_at"?: string,"driver_net_paise": number,"drop_stop_id": string,"fare_paise": number,"gst_paise": number,"id"?: string,"pickup_stop_id": string,"seq"?: number,"total_paise": number,"trip_id": string
                  }
                  Update: {
                    "booking_id"?: string,"commission_paise"?: number,"created_at"?: string,"driver_net_paise"?: number,"drop_stop_id"?: string,"fare_paise"?: number,"gst_paise"?: number,"id"?: string,"pickup_stop_id"?: string,"seq"?: number,"total_paise"?: number,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_legs_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "booking_legs_drop_fkey"
      columns: ["drop_stop_id","trip_id"]
isOneToOne: false
      referencedRelation: "trip_stops"
      referencedColumns: ["id","trip_id"]
    },{
      foreignKeyName: "booking_legs_pickup_fkey"
      columns: ["pickup_stop_id","trip_id"]
isOneToOne: false
      referencedRelation: "trip_stops"
      referencedColumns: ["id","trip_id"]
    },{
      foreignKeyName: "booking_legs_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"booking_seats": {
                  Row: {
                    "booking_leg_id": string,"cancellation_fee_paise": number,"cancelled_at": string | null,"commission_paise": number,"created_at": string,"fare_paise": number,"gst_paise": number,"id": string,"passenger_age": number | null,"passenger_gender": Database["public"]['Enums']["gender"],"passenger_name": string,"price_paise": number,"refund_paise": number,"status": Database["public"]['Enums']["booking_seat_status"],"trip_id": string,"trip_seat_id": string,"women_only_adjacent": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_leg_id": string,"cancellation_fee_paise"?: number,"cancelled_at"?: string | null,"commission_paise": number,"created_at"?: string,"fare_paise": number,"gst_paise": number,"id"?: string,"passenger_age"?: number | null,"passenger_gender": Database["public"]['Enums']["gender"],"passenger_name": string,"price_paise": number,"refund_paise"?: number,"status"?: Database["public"]['Enums']["booking_seat_status"],"trip_id": string,"trip_seat_id": string,"women_only_adjacent"?: boolean
                  }
                  Update: {
                    "booking_leg_id"?: string,"cancellation_fee_paise"?: number,"cancelled_at"?: string | null,"commission_paise"?: number,"created_at"?: string,"fare_paise"?: number,"gst_paise"?: number,"id"?: string,"passenger_age"?: number | null,"passenger_gender"?: Database["public"]['Enums']["gender"],"passenger_name"?: string,"price_paise"?: number,"refund_paise"?: number,"status"?: Database["public"]['Enums']["booking_seat_status"],"trip_id"?: string,"trip_seat_id"?: string,"women_only_adjacent"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_seats_leg_fkey"
      columns: ["booking_leg_id","trip_id"]
isOneToOne: false
      referencedRelation: "booking_legs"
      referencedColumns: ["id","trip_id"]
    },{
      foreignKeyName: "booking_seats_seat_fkey"
      columns: ["trip_seat_id","trip_id"]
isOneToOne: false
      referencedRelation: "trip_seats"
      referencedColumns: ["id","trip_id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "cancel_reason": string | null,"cancellation_fee_paise": number,"cancelled_at": string | null,"cancelled_by": Database["public"]['Enums']["cancel_actor"] | null,"code": string,"commission_bps": number,"commission_paise": number,"confirmed_at": string | null,"contact_phone": string | null,"created_at": string,"driver_net_paise": number,"fare_paise": number,"gst_paise": number,"gst_rate_bps": number,"hold_expires_at": string | null,"id": string,"passenger_id": string,"refund_paise": number,"status": Database["public"]['Enums']["booking_status"],"total_paise": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancellation_fee_paise"?: number,"cancelled_at"?: string | null,"cancelled_by"?: Database["public"]['Enums']["cancel_actor"] | null,"code"?: string,"commission_bps": number,"commission_paise": number,"confirmed_at"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"driver_net_paise": number,"fare_paise": number,"gst_paise": number,"gst_rate_bps": number,"hold_expires_at"?: string | null,"id"?: string,"passenger_id": string,"refund_paise"?: number,"status"?: Database["public"]['Enums']["booking_status"],"total_paise": number,"updated_at"?: string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancellation_fee_paise"?: number,"cancelled_at"?: string | null,"cancelled_by"?: Database["public"]['Enums']["cancel_actor"] | null,"code"?: string,"commission_bps"?: number,"commission_paise"?: number,"confirmed_at"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"driver_net_paise"?: number,"fare_paise"?: number,"gst_paise"?: number,"gst_rate_bps"?: number,"hold_expires_at"?: string | null,"id"?: string,"passenger_id"?: string,"refund_paise"?: number,"status"?: Database["public"]['Enums']["booking_status"],"total_paise"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_passenger_id_fkey"
      columns: ["passenger_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cities": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"name": string,"slug": string,"state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"slug": string,"state": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"slug"?: string,"state"?: string
                  }
                  Relationships: [
                    
                  ]
                },"complaint_events": {
                  Row: {
                    "actor_id": string | null,"complaint_id": string,"created_at": string,"from_status": Database["public"]['Enums']["complaint_status"] | null,"id": number,"note": string | null,"to_status": Database["public"]['Enums']["complaint_status"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"complaint_id": string,"created_at"?: string,"from_status"?: Database["public"]['Enums']["complaint_status"] | null,"id"?: never,"note"?: string | null,"to_status"?: Database["public"]['Enums']["complaint_status"] | null
                  }
                  Update: {
                    "actor_id"?: string | null,"complaint_id"?: string,"created_at"?: string,"from_status"?: Database["public"]['Enums']["complaint_status"] | null,"id"?: never,"note"?: string | null,"to_status"?: Database["public"]['Enums']["complaint_status"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "complaint_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "complaint_events_complaint_id_fkey"
      columns: ["complaint_id"]
isOneToOne: false
      referencedRelation: "complaints"
      referencedColumns: ["id"]
    }
                  ]
                },"complaints": {
                  Row: {
                    "assigned_to": string | null,"booking_id": string | null,"category": Database["public"]['Enums']["complaint_category"],"created_at": string,"description": string,"first_response_at": string | null,"id": string,"raised_by": string,"resolution": string | null,"resolved_at": string | null,"respond_by": string,"status": Database["public"]['Enums']["complaint_status"],"trip_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"booking_id"?: string | null,"category": Database["public"]['Enums']["complaint_category"],"created_at"?: string,"description": string,"first_response_at"?: string | null,"id"?: string,"raised_by": string,"resolution"?: string | null,"resolved_at"?: string | null,"respond_by": string,"status"?: Database["public"]['Enums']["complaint_status"],"trip_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"booking_id"?: string | null,"category"?: Database["public"]['Enums']["complaint_category"],"created_at"?: string,"description"?: string,"first_response_at"?: string | null,"id"?: string,"raised_by"?: string,"resolution"?: string | null,"resolved_at"?: string | null,"respond_by"?: string,"status"?: Database["public"]['Enums']["complaint_status"],"trip_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "complaints_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "complaints_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "complaints_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "complaints_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"driver_documents": {
                  Row: {
                    "created_at": string,"doc_number": string | null,"doc_type": Database["public"]['Enums']["kyc_doc_type"],"driver_id": string,"expires_on": string | null,"id": string,"issued_on": string | null,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["review_status"],"storage_path": string,"vehicle_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"doc_number"?: string | null,"doc_type": Database["public"]['Enums']["kyc_doc_type"],"driver_id": string,"expires_on"?: string | null,"id"?: string,"issued_on"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["review_status"],"storage_path": string,"vehicle_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"doc_number"?: string | null,"doc_type"?: Database["public"]['Enums']["kyc_doc_type"],"driver_id"?: string,"expires_on"?: string | null,"id"?: string,"issued_on"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["review_status"],"storage_path"?: string,"vehicle_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_documents_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "driver_documents_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "driver_documents_vehicle_fkey"
      columns: ["vehicle_id","driver_id"]
isOneToOne: false
      referencedRelation: "vehicles"
      referencedColumns: ["id","driver_id"]
    }
                  ]
                },"driver_payout_accounts": {
                  Row: {
                    "account_holder_name": string,"bank_account_number": string | null,"created_at": string,"driver_id": string,"ifsc": string | null,"updated_at": string,"upi_vpa": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_holder_name": string,"bank_account_number"?: string | null,"created_at"?: string,"driver_id": string,"ifsc"?: string | null,"updated_at"?: string,"upi_vpa"?: string | null
                  }
                  Update: {
                    "account_holder_name"?: string,"bank_account_number"?: string | null,"created_at"?: string,"driver_id"?: string,"ifsc"?: string | null,"updated_at"?: string,"upi_vpa"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_payout_accounts_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: true
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    }
                  ]
                },"drivers": {
                  Row: {
                    "created_at": string,"display_name": string,"kyc_rejection_reason": string | null,"kyc_reviewed_at": string | null,"kyc_reviewed_by": string | null,"kyc_status": Database["public"]['Enums']["kyc_status"],"kyc_submitted_at": string | null,"photo_path": string | null,"rating_avg": number | null,"rating_count": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"kyc_rejection_reason"?: string | null,"kyc_reviewed_at"?: string | null,"kyc_reviewed_by"?: string | null,"kyc_status"?: Database["public"]['Enums']["kyc_status"],"kyc_submitted_at"?: string | null,"photo_path"?: string | null,"rating_avg"?: number | null,"rating_count"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"kyc_rejection_reason"?: string | null,"kyc_reviewed_at"?: string | null,"kyc_reviewed_by"?: string | null,"kyc_status"?: Database["public"]['Enums']["kyc_status"],"kyc_submitted_at"?: string | null,"photo_path"?: string | null,"rating_avg"?: number | null,"rating_count"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drivers_kyc_reviewed_by_fkey"
      columns: ["kyc_reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "drivers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hubs": {
                  Row: {
                    "address": string | null,"city_id": string,"created_at": string,"id": string,"is_active": boolean,"landmark": string | null,"lat": number,"lng": number,"name": string,"slug": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"city_id": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"landmark"?: string | null,"lat": number,"lng": number,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"city_id"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"landmark"?: string | null,"lat"?: number,"lng"?: number,"name"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hubs_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"ledger_entries": {
                  Row: {
                    "amount_paise": number,"booking_leg_id": string | null,"booking_seat_id": string | null,"created_at": string,"created_by": string | null,"driver_id": string,"entry_type": Database["public"]['Enums']["ledger_entry_type"],"id": number,"note": string | null,"refund_id": string | null,"trip_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"booking_leg_id"?: string | null,"booking_seat_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"driver_id": string,"entry_type": Database["public"]['Enums']["ledger_entry_type"],"id"?: never,"note"?: string | null,"refund_id"?: string | null,"trip_id"?: string | null
                  }
                  Update: {
                    "amount_paise"?: number,"booking_leg_id"?: string | null,"booking_seat_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"driver_id"?: string,"entry_type"?: Database["public"]['Enums']["ledger_entry_type"],"id"?: never,"note"?: string | null,"refund_id"?: string | null,"trip_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_entries_booking_leg_id_fkey"
      columns: ["booking_leg_id"]
isOneToOne: false
      referencedRelation: "booking_legs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_booking_seat_id_fkey"
      columns: ["booking_seat_id"]
isOneToOne: false
      referencedRelation: "booking_seats"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "ledger_entries_refund_id_fkey"
      columns: ["refund_id"]
isOneToOne: true
      referencedRelation: "refunds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_events": {
                  Row: {
                    "error": string | null,"event_id": string,"event_type": string,"id": number,"payload": NonNullable<Json>,"processed_at": string | null,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "error"?: string | null,"event_id": string,"event_type": string,"id"?: never,"payload": NonNullable<Json>,"processed_at"?: string | null,"provider"?: string,"received_at"?: string
                  }
                  Update: {
                    "error"?: string | null,"event_id"?: string,"event_type"?: string,"id"?: never,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payments": {
                  Row: {
                    "amount_paise": number,"booking_id": string,"captured_at": string | null,"created_at": string,"currency": string,"id": string,"method": string | null,"provider": string,"provider_order_id": string,"provider_payment_id": string | null,"raw": Json | null,"status": Database["public"]['Enums']["payment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"booking_id": string,"captured_at"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"method"?: string | null,"provider"?: string,"provider_order_id": string,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount_paise"?: number,"booking_id"?: string,"captured_at"?: string | null,"created_at"?: string,"currency"?: string,"id"?: string,"method"?: string | null,"provider"?: string,"provider_order_id"?: string,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"payout_items": {
                  Row: {
                    "ledger_entry_id": number,"payout_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ledger_entry_id": number,"payout_id": string
                  }
                  Update: {
                    "ledger_entry_id"?: number,"payout_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payout_items_ledger_entry_id_fkey"
      columns: ["ledger_entry_id"]
isOneToOne: true
      referencedRelation: "ledger_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payout_items_payout_id_fkey"
      columns: ["payout_id"]
isOneToOne: false
      referencedRelation: "payouts"
      referencedColumns: ["id"]
    }
                  ]
                },"payouts": {
                  Row: {
                    "amount_paise": number,"bank_reference": string | null,"created_at": string,"driver_id": string,"id": string,"method": string,"note": string | null,"paid_at": string | null,"paid_by": string | null,"period_end": string,"period_start": string,"status": Database["public"]['Enums']["payout_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"bank_reference"?: string | null,"created_at"?: string,"driver_id": string,"id"?: string,"method"?: string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"period_end": string,"period_start": string,"status"?: Database["public"]['Enums']["payout_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount_paise"?: number,"bank_reference"?: string | null,"created_at"?: string,"driver_id"?: string,"id"?: string,"method"?: string,"note"?: string | null,"paid_at"?: string | null,"paid_by"?: string | null,"period_end"?: string,"period_start"?: string,"status"?: Database["public"]['Enums']["payout_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payouts_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "payouts_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_settings": {
                  Row: {
                    "booking_cutoff_minutes": number,"cancellation_fee_bps": number,"cancellation_fee_cap_paise": number,"cancellation_window_hours": number,"commission_bps": number,"complaint_response_hours": number,"gst_rate_bps": number,"id": boolean,"max_held_seats_per_account": number,"payment_window_minutes": number,"police_verification_max_age_months": number,"refund_after_booking_close": boolean,"seat_hold_minutes": number,"sos_backup_after_minutes": number,"trip_start_window_minutes": number,"unpaid_hold_block_hours": number,"unpaid_holds_per_trip_limit": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_cutoff_minutes"?: number,"cancellation_fee_bps"?: number,"cancellation_fee_cap_paise"?: number,"cancellation_window_hours"?: number,"commission_bps"?: number,"complaint_response_hours"?: number,"gst_rate_bps"?: number,"id"?: boolean,"max_held_seats_per_account"?: number,"payment_window_minutes"?: number,"police_verification_max_age_months"?: number,"refund_after_booking_close"?: boolean,"seat_hold_minutes"?: number,"sos_backup_after_minutes"?: number,"trip_start_window_minutes"?: number,"unpaid_hold_block_hours"?: number,"unpaid_holds_per_trip_limit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "booking_cutoff_minutes"?: number,"cancellation_fee_bps"?: number,"cancellation_fee_cap_paise"?: number,"cancellation_window_hours"?: number,"commission_bps"?: number,"complaint_response_hours"?: number,"gst_rate_bps"?: number,"id"?: boolean,"max_held_seats_per_account"?: number,"payment_window_minutes"?: number,"police_verification_max_age_months"?: number,"refund_after_booking_close"?: boolean,"seat_hold_minutes"?: number,"sos_backup_after_minutes"?: number,"trip_start_window_minutes"?: number,"unpaid_hold_block_hours"?: number,"unpaid_holds_per_trip_limit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"emergency_contact_name": string | null,"emergency_contact_phone": string | null,"full_name": string | null,"gender": Database["public"]['Enums']["gender"] | null,"id": string,"phone": string | null,"photo_path": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"full_name"?: string | null,"gender"?: Database["public"]['Enums']["gender"] | null,"id": string,"phone"?: string | null,"photo_path"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"full_name"?: string | null,"gender"?: Database["public"]['Enums']["gender"] | null,"id"?: string,"phone"?: string | null,"photo_path"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ratings": {
                  Row: {
                    "booking_leg_id": string,"comment": string | null,"created_at": string,"direction": Database["public"]['Enums']["rating_direction"],"id": string,"ratee_id": string,"rater_id": string,"stars": number
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_leg_id": string,"comment"?: string | null,"created_at"?: string,"direction": Database["public"]['Enums']["rating_direction"],"id"?: string,"ratee_id": string,"rater_id": string,"stars": number
                  }
                  Update: {
                    "booking_leg_id"?: string,"comment"?: string | null,"created_at"?: string,"direction"?: Database["public"]['Enums']["rating_direction"],"id"?: string,"ratee_id"?: string,"rater_id"?: string,"stars"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ratings_booking_leg_id_fkey"
      columns: ["booking_leg_id"]
isOneToOne: false
      referencedRelation: "booking_legs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ratings_ratee_id_fkey"
      columns: ["ratee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ratings_rater_id_fkey"
      columns: ["rater_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"refunds": {
                  Row: {
                    "amount_paise": number,"booking_id": string,"created_at": string,"id": string,"initiated_by": string | null,"note": string | null,"payment_id": string,"processed_at": string | null,"provider_refund_id": string | null,"reason": Database["public"]['Enums']["refund_reason"],"status": Database["public"]['Enums']["refund_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"booking_id": string,"created_at"?: string,"id"?: string,"initiated_by"?: string | null,"note"?: string | null,"payment_id": string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason": Database["public"]['Enums']["refund_reason"],"status"?: Database["public"]['Enums']["refund_status"]
                  }
                  Update: {
                    "amount_paise"?: number,"booking_id"?: string,"created_at"?: string,"id"?: string,"initiated_by"?: string | null,"note"?: string | null,"payment_id"?: string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason"?: Database["public"]['Enums']["refund_reason"],"status"?: Database["public"]['Enums']["refund_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_initiated_by_fkey"
      columns: ["initiated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"review_notes": {
                  Row: {
                    "audit_id": number,"created_at": string,"note": string,"subject_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audit_id": number,"created_at"?: string,"note": string,"subject_id": string
                  }
                  Update: {
                    "audit_id"?: number,"created_at"?: string,"note"?: string,"subject_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_notes_audit_id_fkey"
      columns: ["audit_id"]
isOneToOne: true
      referencedRelation: "audit_log"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_notes_subject_id_fkey"
      columns: ["subject_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"route_hubs": {
                  Row: {
                    "hub_id": string,"kind": Database["public"]['Enums']["stop_kind"],"offset_minutes": number,"route_id": string,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "hub_id": string,"kind": Database["public"]['Enums']["stop_kind"],"offset_minutes"?: number,"route_id": string,"seq": number
                  }
                  Update: {
                    "hub_id"?: string,"kind"?: Database["public"]['Enums']["stop_kind"],"offset_minutes"?: number,"route_id"?: string,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "route_hubs_hub_id_fkey"
      columns: ["hub_id"]
isOneToOne: false
      referencedRelation: "hubs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "route_hubs_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "routes"
      referencedColumns: ["id"]
    }
                  ]
                },"routes": {
                  Row: {
                    "created_at": string,"dest_city_id": string,"distance_km": number,"id": string,"is_active": boolean,"origin_city_id": string,"reference_seat_fare_paise": number | null,"typical_duration_min": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dest_city_id": string,"distance_km": number,"id"?: string,"is_active"?: boolean,"origin_city_id": string,"reference_seat_fare_paise"?: number | null,"typical_duration_min": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"dest_city_id"?: string,"distance_km"?: number,"id"?: string,"is_active"?: boolean,"origin_city_id"?: string,"reference_seat_fare_paise"?: number | null,"typical_duration_min"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "routes_dest_city_id_fkey"
      columns: ["dest_city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "routes_origin_city_id_fkey"
      columns: ["origin_city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"seat_layout_neighbours": {
                  Row: {
                    "layout_id": string,"seat_a": string,"seat_b": string
                  }
                  ComputedFields: never
                  Insert: {
                    "layout_id": string,"seat_a": string,"seat_b": string
                  }
                  Update: {
                    "layout_id"?: string,"seat_a"?: string,"seat_b"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "seat_layout_neighbours_a_fkey"
      columns: ["layout_id","seat_a"]
isOneToOne: false
      referencedRelation: "seat_layout_seats"
      referencedColumns: ["layout_id","seat_code"]
    },{
      foreignKeyName: "seat_layout_neighbours_b_fkey"
      columns: ["layout_id","seat_b"]
isOneToOne: false
      referencedRelation: "seat_layout_seats"
      referencedColumns: ["layout_id","seat_code"]
    }
                  ]
                },"seat_layout_seats": {
                  Row: {
                    "col_no": number,"layout_id": string,"row_no": number,"seat_class": Database["public"]['Enums']["seat_class"],"seat_code": string,"seat_no": number
                  }
                  ComputedFields: never
                  Insert: {
                    "col_no": number,"layout_id": string,"row_no": number,"seat_class": Database["public"]['Enums']["seat_class"],"seat_code": string,"seat_no": number
                  }
                  Update: {
                    "col_no"?: number,"layout_id"?: string,"row_no"?: number,"seat_class"?: Database["public"]['Enums']["seat_class"],"seat_code"?: string,"seat_no"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "seat_layout_seats_layout_id_fkey"
      columns: ["layout_id"]
isOneToOne: false
      referencedRelation: "seat_layouts"
      referencedColumns: ["id"]
    }
                  ]
                },"seat_layouts": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"passenger_seat_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"passenger_seat_count": number
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"passenger_seat_count"?: number
                  }
                  Relationships: [
                    
                  ]
                },"settings_history": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"id": number,"new_values": NonNullable<Json>,"old_values": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_values": NonNullable<Json>,"old_values": NonNullable<Json>
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_values"?: NonNullable<Json>,"old_values"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "settings_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sms_messages": {
                  Row: {
                    "attempts": number,"body": string,"claimed_at": string | null,"created_at": string,"error": string | null,"id": string,"next_attempt_at": string,"provider": string | null,"provider_ref": string | null,"purpose": Database["public"]['Enums']["sms_purpose"],"sent_at": string | null,"sos_alert_id": string,"status": Database["public"]['Enums']["sms_status"],"to_name": string | null,"to_phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"body": string,"claimed_at"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"next_attempt_at"?: string,"provider"?: string | null,"provider_ref"?: string | null,"purpose": Database["public"]['Enums']["sms_purpose"],"sent_at"?: string | null,"sos_alert_id": string,"status"?: Database["public"]['Enums']["sms_status"],"to_name"?: string | null,"to_phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"body"?: string,"claimed_at"?: string | null,"created_at"?: string,"error"?: string | null,"id"?: string,"next_attempt_at"?: string,"provider"?: string | null,"provider_ref"?: string | null,"purpose"?: Database["public"]['Enums']["sms_purpose"],"sent_at"?: string | null,"sos_alert_id"?: string,"status"?: Database["public"]['Enums']["sms_status"],"to_name"?: string | null,"to_phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sms_messages_sos_alert_id_fkey"
      columns: ["sos_alert_id"]
isOneToOne: false
      referencedRelation: "sos_alerts"
      referencedColumns: ["id"]
    }
                  ]
                },"sos_alerts": {
                  Row: {
                    "acknowledged_at": string | null,"acknowledged_by": string | null,"booking_id": string | null,"created_at": string,"id": string,"lat": number | null,"lng": number | null,"message": string | null,"raised_by": string,"resolution_note": string | null,"resolved_at": string | null,"resolved_by": string | null,"status": Database["public"]['Enums']["sos_status"],"trip_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"booking_id"?: string | null,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"message"?: string | null,"raised_by": string,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["sos_status"],"trip_id"?: string | null
                  }
                  Update: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"booking_id"?: string | null,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"message"?: string | null,"raised_by"?: string,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["sos_status"],"trip_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sos_alerts_acknowledged_by_fkey"
      columns: ["acknowledged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_alerts_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_alerts_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_alerts_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_alerts_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_locations": {
                  Row: {
                    "accuracy_m": number | null,"created_at": string,"heading": number | null,"id": number,"lat": number,"lng": number,"recorded_at": string,"speed_mps": number | null,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"created_at"?: string,"heading"?: number | null,"id"?: never,"lat": number,"lng": number,"recorded_at": string,"speed_mps"?: number | null,"trip_id": string
                  }
                  Update: {
                    "accuracy_m"?: number | null,"created_at"?: string,"heading"?: number | null,"id"?: never,"lat"?: number,"lng"?: number,"recorded_at"?: string,"speed_mps"?: number | null,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_locations_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_manifests": {
                  Row: {
                    "generated_at": string,"passenger_count": number,"pdf_path": string | null,"snapshot": NonNullable<Json>,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "generated_at"?: string,"passenger_count": number,"pdf_path"?: string | null,"snapshot": NonNullable<Json>,"trip_id": string
                  }
                  Update: {
                    "generated_at"?: string,"passenger_count"?: number,"pdf_path"?: string | null,"snapshot"?: NonNullable<Json>,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_manifests_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: true
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_seats": {
                  Row: {
                    "booking_id": string | null,"col_no": number,"held_until": string | null,"id": string,"price_paise": number,"row_no": number,"seat_class": Database["public"]['Enums']["seat_class"],"seat_code": string,"seat_no": number,"status": Database["public"]['Enums']["seat_status"],"trip_id": string,"updated_at": string,"women_only": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id"?: string | null,"col_no": number,"held_until"?: string | null,"id"?: string,"price_paise": number,"row_no": number,"seat_class": Database["public"]['Enums']["seat_class"],"seat_code": string,"seat_no": number,"status"?: Database["public"]['Enums']["seat_status"],"trip_id": string,"updated_at"?: string,"women_only"?: boolean
                  }
                  Update: {
                    "booking_id"?: string | null,"col_no"?: number,"held_until"?: string | null,"id"?: string,"price_paise"?: number,"row_no"?: number,"seat_class"?: Database["public"]['Enums']["seat_class"],"seat_code"?: string,"seat_no"?: number,"status"?: Database["public"]['Enums']["seat_status"],"trip_id"?: string,"updated_at"?: string,"women_only"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_seats_booking_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trip_seats_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_selfies": {
                  Row: {
                    "driver_id": string,"id": string,"match_score": number | null,"match_status": Database["public"]['Enums']["face_match_status"],"storage_path": string,"taken_at": string,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "driver_id": string,"id"?: string,"match_score"?: number | null,"match_status"?: Database["public"]['Enums']["face_match_status"],"storage_path": string,"taken_at"?: string,"trip_id": string
                  }
                  Update: {
                    "driver_id"?: string,"id"?: string,"match_score"?: number | null,"match_status"?: Database["public"]['Enums']["face_match_status"],"storage_path"?: string,"taken_at"?: string,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_selfies_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "trip_selfies_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: true
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_share_links": {
                  Row: {
                    "booking_id": string | null,"created_at": string,"created_by": string,"expires_at": string,"id": string,"revoked_at": string | null,"token": string,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id"?: string | null,"created_at"?: string,"created_by": string,"expires_at": string,"id"?: string,"revoked_at"?: string | null,"token"?: string,"trip_id": string
                  }
                  Update: {
                    "booking_id"?: string | null,"created_at"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"token"?: string,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_share_links_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trip_share_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trip_share_links_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_stops": {
                  Row: {
                    "created_at": string,"hub_id": string,"id": string,"kind": Database["public"]['Enums']["stop_kind"],"route_id": string,"scheduled_at": string,"seq": number,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"hub_id": string,"id"?: string,"kind": Database["public"]['Enums']["stop_kind"],"route_id": string,"scheduled_at": string,"seq": number,"trip_id": string
                  }
                  Update: {
                    "created_at"?: string,"hub_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["stop_kind"],"route_id"?: string,"scheduled_at"?: string,"seq"?: number,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_stops_route_hub_fkey"
      columns: ["route_id","hub_id","kind"]
isOneToOne: false
      referencedRelation: "route_hubs"
      referencedColumns: ["route_id","hub_id","kind"]
    },{
      foreignKeyName: "trip_stops_trip_fkey"
      columns: ["trip_id","route_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id","route_id"]
    }
                  ]
                },"trips": {
                  Row: {
                    "base_seat_price_paise": number | null,"booking_closes_at": string,"booking_mode": Database["public"]['Enums']["booking_mode"],"cancel_reason": string | null,"cancelled_at": string | null,"compare_at_fare_paise": number | null,"created_at": string,"departure_at": string,"driver_id": string,"ended_at": string | null,"est_arrival_at": string | null,"id": string,"is_return_deal": boolean,"notes": string | null,"route_id": string,"started_at": string | null,"status": Database["public"]['Enums']["trip_status"],"updated_at": string,"vehicle_id": string,"whole_vehicle_price_paise": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base_seat_price_paise"?: number | null,"booking_closes_at": string,"booking_mode"?: Database["public"]['Enums']["booking_mode"],"cancel_reason"?: string | null,"cancelled_at"?: string | null,"compare_at_fare_paise"?: number | null,"created_at"?: string,"departure_at": string,"driver_id": string,"ended_at"?: string | null,"est_arrival_at"?: string | null,"id"?: string,"is_return_deal"?: boolean,"notes"?: string | null,"route_id": string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["trip_status"],"updated_at"?: string,"vehicle_id": string,"whole_vehicle_price_paise"?: number | null
                  }
                  Update: {
                    "base_seat_price_paise"?: number | null,"booking_closes_at"?: string,"booking_mode"?: Database["public"]['Enums']["booking_mode"],"cancel_reason"?: string | null,"cancelled_at"?: string | null,"compare_at_fare_paise"?: number | null,"created_at"?: string,"departure_at"?: string,"driver_id"?: string,"ended_at"?: string | null,"est_arrival_at"?: string | null,"id"?: string,"is_return_deal"?: boolean,"notes"?: string | null,"route_id"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["trip_status"],"updated_at"?: string,"vehicle_id"?: string,"whole_vehicle_price_paise"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "trips_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "trips_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "routes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trips_vehicle_fkey"
      columns: ["vehicle_id","driver_id"]
isOneToOne: false
      referencedRelation: "vehicles"
      referencedColumns: ["id","driver_id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["user_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"role": Database["public"]['Enums']["user_role"],"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"vehicles": {
                  Row: {
                    "color": string | null,"created_at": string,"driver_id": string,"has_ac": boolean,"id": string,"layout_id": string,"luggage_note": string | null,"make": string,"model": string,"permit_type": string | null,"plate_type": Database["public"]['Enums']["plate_type"],"registration_number": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["vehicle_status"],"updated_at": string,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string | null,"created_at"?: string,"driver_id": string,"has_ac"?: boolean,"id"?: string,"layout_id": string,"luggage_note"?: string | null,"make": string,"model": string,"permit_type"?: string | null,"plate_type"?: Database["public"]['Enums']["plate_type"],"registration_number": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["vehicle_status"],"updated_at"?: string,"year"?: number | null
                  }
                  Update: {
                    "color"?: string | null,"created_at"?: string,"driver_id"?: string,"has_ac"?: boolean,"id"?: string,"layout_id"?: string,"luggage_note"?: string | null,"make"?: string,"model"?: string,"permit_type"?: string | null,"plate_type"?: Database["public"]['Enums']["plate_type"],"registration_number"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["vehicle_status"],"updated_at"?: string,"year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vehicles_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "vehicles_layout_id_fkey"
      columns: ["layout_id"]
isOneToOne: false
      referencedRelation: "seat_layouts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vehicles_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "booking_admin_view":
{ Args: { "p_id": string }; Returns: Json
                           },
"booking_cancel":
{ Args: { "p_booking_id": string,"p_user_id": string }; Returns: {
              "refund_id": string,"refund_paise": number
            }[]
                           },
"booking_ratings_admin":
{ Args: { "p_booking_id": string }; Returns: Json
                           },
"booking_search":
{ Args: { "p_query": string }; Returns: {
              "code": string,"created_at": string,"departure_at": string,"id": string,"passenger_name": string,"passenger_phone": string,"seats": number,"status": Database["public"]['Enums']["booking_status"],"total_paise": number,"trip_id": string,"trip_label": string
            }[]
                           },
"cancellation_quote":
{ Args: { "p_booking_id": string }; Returns: {
              "fee_paise": number,"price_paise": number,"refund_paise": number,"seat_code": string,"tier": string
            }[]
                           },
"city_add":
{ Args: { "p_name": string,"p_state": string }; Returns: string
                           },
"complaint_detail":
{ Args: { "p_id": string }; Returns: Json
                           },
"complaint_log":
{ Args: { "p_booking_code": string,"p_category": Database["public"]['Enums']["complaint_category"],"p_description": string,"p_phone": string }; Returns: string
                           },
"complaint_queue":
{ Args: { "p_closed"?: boolean }; Returns: {
              "assigned_to_name": string,"booking_code": string,"category": Database["public"]['Enums']["complaint_category"],"created_at": string,"id": string,"raised_by_driver": boolean,"raised_by_name": string,"raised_by_phone": string,"resolved_at": string,"respond_by": string,"status": Database["public"]['Enums']["complaint_status"],"summary": string,"trip_label": string
            }[]
                           },
"complaint_raise":
{ Args: { "p_booking_id": string,"p_category": Database["public"]['Enums']["complaint_category"],"p_description": string }; Returns: string
                           },
"create_trip":
{ Args: { "p_base_seat_price_paise": number,"p_departure_at": string,"p_drop_hub_ids": (string)[],"p_is_return_deal"?: boolean,"p_notes"?: string,"p_pickup_hub_ids": (string)[],"p_publish"?: boolean,"p_route_id": string,"p_seat_adjustments"?: Json,"p_vehicle_id": string }; Returns: string
                           },
"hold_seats":
{ Args: { "p_drop_stop_id": string,"p_passengers": Json,"p_pickup_stop_id": string,"p_trip_id": string }; Returns: string
                           },
"hub_list":
{ Args: Record<PropertyKey, never>; Returns: {
              "address": string,"city_id": string,"city_name": string,"id": string,"is_active": boolean,"landmark": string,"lat": number,"lng": number,"name": string,"routes": number,"upcoming_trips": number
            }[]
                           },
"hub_save":
{ Args: { "p_address": string,"p_city_id": string,"p_id": string,"p_landmark": string,"p_lat": number,"p_lng": number,"p_name": string }; Returns: string
                           },
"my_account":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_complaints":
{ Args: Record<PropertyKey, never>; Returns: {
              "booking_code": string,"booking_id": string,"category": Database["public"]['Enums']["complaint_category"],"created_at": string,"departure_at": string,"description": string,"id": string,"resolution": string,"resolved_at": string,"respond_by": string,"status": Database["public"]['Enums']["complaint_status"],"trip_label": string
            }[]
                           },
"my_earnings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_rating":
{ Args: { "p_booking_id": string }; Returns: Json
                           },
"ops_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"payment_confirm":
{ Args: { "p_amount_paise": number,"p_method"?: string,"p_order_id": string,"p_payment_id": string,"p_raw"?: Json }; Returns: {
              "booking_id": string,"outcome": string,"refund_id": string,"refund_paise": number
            }[]
                           },
"payment_event_record":
{ Args: { "p_event_id": string,"p_event_type": string,"p_payload": Json }; Returns: boolean
                           },
"payment_failed":
{ Args: { "p_order_id": string,"p_payment_id": string,"p_raw"?: Json }; Returns: undefined
                           },
"payment_prepare":
{ Args: { "p_booking_id": string,"p_user_id": string }; Returns: {
              "amount_paise": number,"booking_code": string,"contact_phone": string,"hold_expires_at": string,"open_order_id": string,"passenger_name": string
            }[]
                           },
"payment_record_order":
{ Args: { "p_amount_paise": number,"p_booking_id": string,"p_order_id": string }; Returns: string
                           },
"payout_mark_paid":
{ Args: { "p_payout_id": string,"p_reference": string }; Returns: undefined
                           },
"payout_release":
{ Args: { "p_failed": boolean,"p_note": string,"p_payout_id": string }; Returns: undefined
                           },
"payouts_admin_view":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"payouts_prepare":
{ Args: { "p_week_end"?: string }; Returns: number
                           },
"publish_trip":
{ Args: { "p_trip_id": string }; Returns: undefined
                           },
"rate_ride":
{ Args: { "p_booking_id": string,"p_comment"?: string,"p_stars": number }; Returns: undefined
                           },
"refund_by_provider_id":
{ Args: { "p_provider_refund_id": string }; Returns: string
                           },
"refund_by_staff":
{ Args: { "p_amount_paise": number,"p_booking_id": string,"p_driver_at_fault"?: boolean,"p_note": string,"p_user_id": string }; Returns: string
                           },
"refund_mark_sent":
{ Args: { "p_reference": string,"p_refund_id": string }; Returns: undefined
                           },
"refund_record":
{ Args: { "p_note"?: string,"p_provider_refund_id": string,"p_refund_id": string,"p_status": Database["public"]['Enums']["refund_status"] }; Returns: undefined
                           },
"refund_target":
{ Args: { "p_refund_id": string }; Returns: {
              "amount_paise": number,"provider_payment_id": string,"status": Database["public"]['Enums']["refund_status"]
            }[]
                           },
"refunds_needing_attention":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount_paise": number,"booking_code": string,"created_at": string,"note": string,"passenger_name": string,"passenger_phone": string,"provider_payment_id": string,"reason": Database["public"]['Enums']["refund_reason"],"refund_id": string,"status": Database["public"]['Enums']["refund_status"]
            }[]
                           },
"release_hold":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"route_add":
{ Args: { "p_dest_city_id": string,"p_distance_km": number,"p_origin_city_id": string,"p_typical_minutes": number }; Returns: string
                           },
"route_stop_add":
{ Args: { "p_hub_id": string,"p_kind": Database["public"]['Enums']["stop_kind"],"p_offset_minutes": number,"p_route_id": string }; Returns: undefined
                           },
"route_stop_move":
{ Args: { "p_earlier": boolean,"p_hub_id": string,"p_route_id": string }; Returns: undefined
                           },
"route_stop_remove":
{ Args: { "p_hub_id": string,"p_route_id": string }; Returns: undefined
                           },
"search_trips":
{ Args: { "p_date": string,"p_from_hub_ids": (string)[],"p_passengers"?: number,"p_to_hub_ids": (string)[] }; Returns: {
              "booking_closes_at": string,"compare_at_fare_paise": number,"driver_name": string,"driver_rating": number,"driver_rating_count": number,"drop_at": string,"drop_hub_name": string,"drop_stop_id": string,"has_ac": boolean,"is_own_trip": boolean,"is_return_deal": boolean,"layout_code": string,"max_price_paise": number,"min_price_paise": number,"pickup_at": string,"pickup_hub_name": string,"pickup_stop_id": string,"seats_left": number,"trip_id": string,"vehicle_color": string,"vehicle_make": string,"vehicle_model": string
            }[]
                           },
"send_sms_without_provider":
{ Args: { "event": Json }; Returns: Json
                           },
"settings_history_list":
{ Args: { "p_limit"?: number }; Returns: {
              "changed_at": string,"changed_by": string,"new_values": Json,"old_values": Json
            }[]
                           },
"share_link_create":
{ Args: { "p_booking_id": string }; Returns: {
              "expires_at": string,"token": string
            }[]
                           },
"share_link_revoke":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"share_link_view":
{ Args: { "p_token": string }; Returns: Json
                           },
"sms_claim":
{ Args: { "p_limit"?: number }; Returns: {
              "attempts": number,"body": string,"id": string,"to_phone": string
            }[]
                           },
"sms_report":
{ Args: { "p_error": string,"p_id": string,"p_outcome": string,"p_provider": string,"p_provider_ref": string }; Returns: undefined
                           },
"sos_list":
{ Args: { "p_include_resolved"?: boolean }; Returns: {
              "acknowledged_at": string,"created_at": string,"driver_name": string,"driver_phone": string,"id": string,"lat": number,"lng": number,"message": string,"raised_by_name": string,"raised_by_phone": string,"resolution_note": string,"resolved_at": string,"status": Database["public"]['Enums']["sos_status"],"trip_id": string,"trip_label": string,"vehicle": string
            }[]
                           },
"sos_raise":
{ Args: { "p_booking_id": string,"p_lat": number,"p_lng": number,"p_message"?: string }; Returns: string
                           },
"trip_admin_view":
{ Args: { "p_id": string }; Returns: Json
                           },
"trip_cancel":
{ Args: { "p_reason": string,"p_trip_id": string,"p_user_id": string }; Returns: {
              "booking_id": string,"refund_id": string,"refund_paise": number
            }[]
                           },
"trip_end":
{ Args: { "p_trip_id": string }; Returns: undefined
                           },
"trip_listing":
{ Args: { "p_trip_id": string }; Returns: {
              "booking_closes_at": string,"compare_at_fare_paise": number,"departure_at": string,"dest_city": string,"driver_name": string,"driver_rating": number,"driver_rating_count": number,"has_ac": boolean,"is_own_trip": boolean,"is_return_deal": boolean,"layout_code": string,"notes": string,"origin_city": string,"registration_number": string,"status": Database["public"]['Enums']["trip_status"],"trip_id": string,"vehicle_color": string,"vehicle_make": string,"vehicle_model": string
            }[]
                           },
"trip_live":
{ Args: { "p_trip_id": string }; Returns: Json
                           },
"trip_locations_add":
{ Args: { "p_points": Json,"p_trip_id": string }; Returns: number
                           },
"trip_manifest":
{ Args: { "p_trip_id": string }; Returns: Json
                           },
"trip_ratings":
{ Args: { "p_trip_id": string }; Returns: {
              "booking_code": string,"booking_id": string,"can_rate": boolean,"passenger_names": string,"seats": number,"stars": number
            }[]
                           },
"trip_seat_map":
{ Args: { "p_trip_id": string }; Returns: {
              "col_no": number,"price_paise": number,"row_no": number,"seat_class": Database["public"]['Enums']["seat_class"],"seat_code": string,"seat_id": string,"seat_no": number,"state": string,"women_only": boolean
            }[]
                           },
"trip_start":
{ Args: { "p_selfie_path": string,"p_trip_id": string }; Returns: undefined
                           },
"trips_on_day":
{ Args: { "p_day": string }; Returns: {
              "departure_at": string,"driver_name": string,"driver_phone": string,"ended_at": string,"id": string,"label": string,"last_position_at": string,"registration": string,"seats_booked": number,"seats_total": number,"started_at": string,"status": Database["public"]['Enums']["trip_status"]
            }[]
                           },
"unpaid_hold_accounts":
{ Args: { "p_days"?: number }; Returns: {
              "full_name": string,"last_at": string,"passenger_id": string,"phone": string,"trips": number,"unpaid_holds": number
            }[]
                           }
          }
          Enums: {
            "booking_mode": "seat"|"whole_vehicle","booking_seat_status": "active"|"cancelled"|"released","booking_status": "pending_payment"|"confirmed"|"completed"|"cancelled"|"expired","cancel_actor": "passenger"|"driver"|"admin"|"system","complaint_category": "driver_behaviour"|"vehicle_condition"|"safety"|"payment_or_refund"|"delay_or_no_show"|"passenger_behaviour"|"other","complaint_status": "open"|"in_review"|"resolved"|"rejected","face_match_status": "not_checked"|"matched"|"mismatch","gender": "female"|"male"|"other"|"undisclosed","kyc_doc_type": "driving_licence"|"police_verification"|"photo"|"vehicle_rc"|"permit"|"insurance","kyc_status": "draft"|"submitted"|"approved"|"rejected"|"suspended","ledger_entry_type": "trip_fare"|"commission"|"refund_reversal"|"adjustment"|"payout","payment_status": "created"|"authorized"|"captured"|"failed","payout_status": "pending"|"paid"|"failed"|"cancelled","plate_type": "commercial"|"private","rating_direction": "passenger_to_driver"|"driver_to_passenger","refund_reason": "passenger_cancellation"|"driver_cancellation"|"paid_after_hold_expired"|"admin_decision"|"duplicate_payment","refund_status": "pending"|"processed"|"failed","review_status": "pending"|"approved"|"rejected","seat_class": "front"|"middle"|"third_row","seat_status": "available"|"held"|"booked"|"blocked","sms_purpose": "sos_oncall"|"sos_backup","sms_status": "queued"|"sending"|"sent"|"failed"|"not_sent","sos_status": "open"|"acknowledged"|"resolved","stop_kind": "pickup"|"drop","trip_status": "draft"|"scheduled"|"booking_closed"|"in_progress"|"completed"|"cancelled","user_role": "passenger"|"driver"|"admin","vehicle_status": "pending"|"approved"|"rejected"|"suspended"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "booking_mode": ["seat", "whole_vehicle"],"booking_seat_status": ["active", "cancelled", "released"],"booking_status": ["pending_payment", "confirmed", "completed", "cancelled", "expired"],"cancel_actor": ["passenger", "driver", "admin", "system"],"complaint_category": ["driver_behaviour", "vehicle_condition", "safety", "payment_or_refund", "delay_or_no_show", "passenger_behaviour", "other"],"complaint_status": ["open", "in_review", "resolved", "rejected"],"face_match_status": ["not_checked", "matched", "mismatch"],"gender": ["female", "male", "other", "undisclosed"],"kyc_doc_type": ["driving_licence", "police_verification", "photo", "vehicle_rc", "permit", "insurance"],"kyc_status": ["draft", "submitted", "approved", "rejected", "suspended"],"ledger_entry_type": ["trip_fare", "commission", "refund_reversal", "adjustment", "payout"],"payment_status": ["created", "authorized", "captured", "failed"],"payout_status": ["pending", "paid", "failed", "cancelled"],"plate_type": ["commercial", "private"],"rating_direction": ["passenger_to_driver", "driver_to_passenger"],"refund_reason": ["passenger_cancellation", "driver_cancellation", "paid_after_hold_expired", "admin_decision", "duplicate_payment"],"refund_status": ["pending", "processed", "failed"],"review_status": ["pending", "approved", "rejected"],"seat_class": ["front", "middle", "third_row"],"seat_status": ["available", "held", "booked", "blocked"],"sms_purpose": ["sos_oncall", "sos_backup"],"sms_status": ["queued", "sending", "sent", "failed", "not_sent"],"sos_status": ["open", "acknowledged", "resolved"],"stop_kind": ["pickup", "drop"],"trip_status": ["draft", "scheduled", "booking_closed", "in_progress", "completed", "cancelled"],"user_role": ["passenger", "driver", "admin"],"vehicle_status": ["pending", "approved", "rejected", "suspended"]
          }
        }
} as const
