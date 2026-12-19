-- 0360 (owner 2026-12-18): a creator can show their Exclusive price, or set it "as inquiry". With inquiry, the offer
-- shows "Inquire" instead of a price; tapping it opens the 1:1 chat with the creator, where the creator's own auto
-- message (set here: price, quality, benefits, periods) is posted in their name. The subscription price
-- (sub_price_cents) is kept as it is either way: it still gates posting and is what a subscription charges.
--
-- Additive and idempotent. Every existing creator stays on 'price'. No semicolon inside any quoted string.

alter table public.creator_membership_settings add column if not exists pricing_mode text not null default 'price';
alter table public.creator_membership_settings add column if not exists inquiry_message text;
comment on column public.creator_membership_settings.pricing_mode is '0360: price (show the price) or inquiry (show Inquire, the auto message opens the chat).';
comment on column public.creator_membership_settings.inquiry_message is '0360: the creator''s auto message for an inquiry, plain text up to 1000 characters.';

do $$
begin
  begin
    alter table public.creator_membership_settings add constraint creator_membership_settings_pricing_mode_chk check (pricing_mode in ('price', 'inquiry'));
  exception when duplicate_object then null;
  end;
  begin
    alter table public.creator_membership_settings add constraint creator_membership_settings_inquiry_message_chk check (inquiry_message is null or char_length(inquiry_message) between 1 and 1000);
  exception when duplicate_object then null;
  end;
end;
$$;
