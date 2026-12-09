# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Channel::WebWidget do
  context 'when
  web widget channel' do
    let!(:channel_widget) { create(:channel_widget) }

    it 'sets Mindbliss support pre chat options' do
      expect(channel_widget.pre_chat_form_enabled).to be true
      expect(channel_widget.pre_chat_form_options['pre_chat_message']).to eq Mindbliss::SupportPreChat::DEFAULT_MESSAGE
      expect(channel_widget.pre_chat_form_options['pre_chat_fields'].length).to eq 3
      expect(field('fullName')).to include('enabled' => true, 'required' => true, 'label' => 'Nombre completo')
      expect(field('phoneNumber')).to include('enabled' => true, 'required' => true, 'label' => 'Telefono o WhatsApp')
      expect(field('emailAddress')).to include('enabled' => false, 'required' => false)
    end

    it 'builds its embed script with an explicit base URL' do
      script = channel_widget.web_widget_script(base_url: 'https://soporte.dracma.club')

      expect(script).to include('var BASE_URL=\"https://soporte.dracma.club\";')
      expect(script).to include('baseUrl: BASE_URL')
    end

    it 'overrides legacy pre chat options for support intake' do
      options = Mindbliss::SupportPreChat.mandatory_options(
        'pre_chat_message' => 'Share your queries or comments here.',
        'pre_chat_fields' => [
          {
            'field_type' => 'standard',
            'label' => 'Email Id',
            'name' => 'emailAddress',
            'type' => 'email',
            'required' => true,
            'enabled' => true
          }
        ]
      )

      expect(options['pre_chat_message']).to eq Mindbliss::SupportPreChat::DEFAULT_MESSAGE
      email_field = options['pre_chat_fields'].find { |item| item['name'] == 'emailAddress' }
      expect(email_field).to include('enabled' => false, 'required' => false)
    end

    def field(name)
      channel_widget.pre_chat_form_options['pre_chat_fields'].find { |item| item['name'] == name }
    end
  end
end
